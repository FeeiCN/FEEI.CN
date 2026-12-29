const manifests = new Map();

function manifestUrl(url) {
  return new URL('search-index-manifest.json', url);
}

function manifestFor(url) {
  const key = url.toString();
  if (!manifests.has(key)) {
    const promise = fetch(manifestUrl(url), {cache: 'no-cache'}).then(async (response) => {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('搜索索引清单暂不可用');
      const manifest = await response.json();
      if (manifest.version !== 1 || !Array.isArray(manifest.groups) || manifest.groups.length !== 5 ||
          manifest.groups.some((group) => !/^search-index-assets\/[a-f0-9]{64}\.json\.gz$/.test(group.file))) {
        throw new Error('搜索索引清单格式无效');
      }
      return manifest;
    }).catch((error) => {
      manifests.delete(key);
      throw error;
    });
    manifests.set(key, promise);
  }
  return manifests.get(key);
}

export async function preloadSearchIndex(url) {
  await manifestFor(new URL(url, globalThis.location?.origin));
}

export async function loadSearchIndex(url, split = false) {
  const target = new URL(url, globalThis.location?.origin);
  const manifest = await manifestFor(target);
  if (!manifest || typeof DecompressionStream === 'undefined') {
    const response = await fetch(target);
    if (!response.ok) throw new Error('搜索索引暂不可用');
    return response.json();
  }
  const groups = manifest.groups.slice();
  if (split && manifest.body) groups[4] = manifest.body;
  return Promise.all(groups.map(group => readShard(target, group.file)));
}

const cache = new Map();

function readShard(target, file) {
  if (!/^search-index-assets\/[a-f0-9]{64}\.json\.gz$/.test(file)) throw new Error('搜索分片路径无效');
  const url = new URL(file, target).href;
  if (!cache.has(url)) {
    const pending = fetchShard(url).catch(error => {
      cache.delete(url);
      throw error;
    });
    if (cache.size >= 24) cache.delete(cache.keys().next().value);
    cache.set(url, pending);
  }
  return cache.get(url);
}

async function fetchShard(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('搜索索引分片暂不可用');
  const bytes = new Uint8Array(await response.arrayBuffer());
  const payload = bytes[0] === 0x1f && bytes[1] === 0x8b
    ? new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    : new Blob([bytes]).stream();
  return new Response(payload).json();
}

export function bodyReader(lunr, url, {schema, terms, parts, texts}) {
  const target = new URL(url, globalThis.location?.origin);
  const dictionary = new Map(terms);
  const tokenSet = lunr.TokenSet.fromArray([...dictionary.keys()]);
  const pipeline = lunr.Pipeline.load(schema.pipeline);

  async function indexes(queries) {
    const selected = new Set();
    for (const {term} of queries) {
      const query = new lunr.Query(schema.fields);
      for (const {value, wildcard, presence, editDistance} of term) {
        query.term(value, {wildcard, presence, ...(editDistance ? {editDistance} : {})});
      }
      for (const clause of query.clauses) {
        for (const word of pipeline.runString(clause.term, {fields: clause.fields})) {
          const matches = tokenSet.intersect(lunr.TokenSet.fromClause({...clause, term: word}));
          for (const match of matches.toArray()) selected.add(match);
        }
      }
    }
    const ids = [...new Set([...selected].map(word => dictionary.get(word)))].sort((a, b) => a - b);
    const shards = await Promise.all(ids.map(id => readShard(target, parts[id])));
    const invertedIndex = [];
    const vectors = new Map();
    for (const [word, posting, weights] of shards.flat().filter(row => selected.has(row[0]))) {
      invertedIndex.push([word, posting]);
      for (let i = 0; i < weights.length; i += 2) {
        const id = weights[i];
        if (!vectors.has(id)) vectors.set(id, []);
        vectors.get(id).push([posting._index, weights[i + 1]]);
      }
    }
    const fieldVectors = Array.from(vectors, ([id, pairs]) => ['t/' + id, pairs.sort((a, b) => a[0] - b[0]).flat()]);
    const documents = Array.from(vectors.keys(), i => ({i}));
    return {type: 4, documents, index: lunr.Index.load({...schema, invertedIndex, fieldVectors})};
  }

  async function hydrate(results, pages) {
    const matches = results.filter(hit => hit.type === 4);
    const ids = new Set(matches.map(hit => Math.floor(hit.document.i / 128)));
    const blocks = await Promise.all([...ids].map(id => readShard(target, texts[id])));
    const docs = new Map(blocks.flat().map(doc => [doc.i, doc]));
    for (const hit of matches) {
      hit.document = docs.get(hit.document.i);
      hit.page = pages.find(page => page.i === hit.document.p);
    }
  }

  return {indexes, hydrate};
}

export async function searchHeadings() {
  const target = new URL('/search-index.json', location.origin);
  const manifest = await manifestFor(target);
  if (!manifest || typeof DecompressionStream === 'undefined') return [];
  return (await readShard(target, manifest.groups[1].file)).documents;
}
