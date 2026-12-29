import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {gunzipSync} from 'node:zlib';
import lunr from 'lunr';
import {compactIndex, writeSearchIndex} from './search_index_storage.mjs';
import {bodyReader, loadSearchIndex, preloadSearchIndex} from '../src/utils/loadSearchIndex.mjs';

const require = createRequire(import.meta.url);
const index = lunr(function () {
  this.ref('i');
  this.field('t');
  this.metadataWhitelist = ['position'];
  this.add({i: 1, t: 'ssrf ssrf ssrf ssrf ssrf attack'});
  this.add({i: 2, t: 'attack prevention'});
});
const groups = Array.from({length: 5}, () => ({documents: [{i: 1, t: 'ssrf ssrf ssrf ssrf ssrf attack'}, {i: 2, t: 'attack prevention'}], index: index.toJSON()}));

test('position compaction preserves corpus, query rank and score', () => {
  const compacted = compactIndex(structuredClone(groups));
  assert.deepEqual(compacted[0].documents, groups[0].documents);
  for (const query of ['ssrf', 'attack', 'att*', 'atack~1', '+ssrf +attack']) {
    const ranked = (item) => lunr.Index.load(item.index).search(query).map(({ref, score}) => ({ref, score}));
    assert.deepEqual(ranked(compacted[0]), ranked(groups[0]), query);
  }
  const positions = lunr.Index.load(compacted[0].index).search('ssrf')[0].matchData.metadata.ssrf.t.position;
  assert.equal(positions.length, 3);
  assert.deepEqual(positions, [[0, 4], [5, 4], [10, 4]]);
});

test('compressed shards round-trip and loader handles HTTP decoding and legacy fallback', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'feei-search-storage-'));
  const originalFetch = globalThis.fetch;
  try {
    const compacted = compactIndex(structuredClone(groups));
    const manifest = await writeSearchIndex(directory, compacted);
    assert.ok(manifest.compressedBytes < manifest.uncompressedBytes);
    const requests = [];
    let autoDecoded = false;
    let legacy = false;
    let badManifest = false;
    let missingShard = false;
    globalThis.fetch = async (target) => {
      const url = new URL(target);
      requests.push(url.pathname);
      if (url.pathname.endsWith('search-index-manifest.json') && legacy) return new Response('', {status: 404});
      if (url.pathname.endsWith('search-index-manifest.json') && badManifest) return Response.json({...manifest, groups: [{file: '../private.json'}, ...manifest.groups.slice(1)]});
      if (missingShard && url.pathname.endsWith('.gz')) return new Response('', {status: 404});
      let bytes = await fs.readFile(path.join(directory, url.pathname.split('/').slice(2).join('/')));
      if (autoDecoded && url.pathname.endsWith('.gz')) bytes = gunzipSync(bytes);
      return new Response(bytes);
    };
    await preloadSearchIndex('https://example.com/first/search-index.json');
    assert.equal(requests.length, 1, 'preload must fetch only manifest');
    assert.deepEqual(await loadSearchIndex('https://example.com/first/search-index.json'), compacted);
    assert.equal(requests.filter((url) => url.endsWith('/search-index.json')).length, 0);
    const url = 'https://example.com/first/search-index.json';
    const partial = await loadSearchIndex(url, true);
    const reader = bodyReader(lunr, url, partial[4]);
    for (const [value, wildcard, editDistance] of [['ssrf', 0], ['atta', 2], ['atack', 0, 1], ['absent', 0]]) {
      const options = {wildcard, presence: lunr.Query.presence.REQUIRED, ...(editDistance ? {editDistance} : {})};
      const result = await reader.indexes([{term: [{value, ...options}]}]);
      const query = q => q.term(value, options);
      const hits = result.index.query(query);
      assert.deepEqual(hits, lunr.Index.load(compacted[4].index).query(query));
      const rows = hits.map(hit => ({type: 4, document: {i: Number(hit.ref)}}));
      await reader.hydrate(rows, []);
      assert.deepEqual(rows.map(hit => hit.document), hits.map(hit => groups[4].documents.find(doc => String(doc.i) === hit.ref)));
    }
    autoDecoded = true;
    assert.deepEqual(await loadSearchIndex('https://example.com/decoded/search-index.json'), compacted);
    legacy = true;
    assert.deepEqual(await loadSearchIndex('https://example.com/legacy/search-index.json'), compacted);
    legacy = false;
    badManifest = true;
    await assert.rejects(loadSearchIndex('https://example.com/unsafe/search-index.json'), /清单格式无效/);
    badManifest = false;
    missingShard = true;
    await assert.rejects(loadSearchIndex('https://example.com/missing/search-index.json'), /分片暂不可用/);
  } finally {
    globalThis.fetch = originalFetch;
    await fs.rm(directory, {recursive: true, force: true});
  }
});

test('worker adapter matches installed plugin and preserves contextual URL', async () => {
  const adapter = require('./search_worker_loader.cjs');
  const entry = require.resolve('@easyops-cn/docusaurus-search-local');
  const worker = path.resolve(path.dirname(entry), '../../client/client/theme/worker.js');
  const resourcePath = path.join(path.dirname(worker), 'SearchBar/SearchBar.jsx');
  const searchBar = adapter.call({resourcePath}, await fs.readFile(resourcePath, 'utf8'));
  assert.doesNotMatch(searchBar, /loadIndex\(\);/);
  assert.match(searchBar, /onFocus=\{onInputFocus\}/);
  const adapted = adapter(await fs.readFile(worker, 'utf8'));
  assert.match(adapted, /const json = await loadSearchIndex\(url, true\)/);
  assert.match(adapted, /await preloadSearchIndex/);
  assert.match(adapted, /searchContext\.replace/);
  const source = adapted.slice(adapted.indexOf('export class SearchWorker'), adapted.indexOf('async function legacyFetchIndexes'));
  const Worker = runInNewContext(source.replace('export class', 'class') + '\nSearchWorker', {
    language: ['en'], tokenize: input => [input], SearchDocumentType: {Title: 0},
    smartQueries: tokens => [{tokens, term: [{value: tokens[0], presence: 2, wildcard: 0}]}],
    sortSearchResults() {}, processTreeStatusOfSearchResults() {},
  });
  const instance = new Worker();
  const page = {i: 1, t: 'Page'};
  const heading = {i: 2, p: 1, t: 'Heading'};
  const result = (id) => ({ref: String(id), matchData: {metadata: {}}, score: 1});
  let bodyQueries = 0;
  instance.lowLevelFetchIndexes = async () => ({
    wrappedIndexes: [
      {type: 0, documents: [page], index: {query: () => []}},
      {type: 1, documents: [heading], index: {query: () => [result(2)]}},
    ],
    body: {
      indexes: async () => {
        bodyQueries++;
        return {type: 4, documents: [{i: 3}], index: {query: () => [result(3)]}};
      },
      hydrate(hits, pages) {
        for (const hit of hits) if (hit.type === 4) hit.page = pages[0];
      },
    },
  });
  const short = await instance.search('/', '', 'heading', 1);
  assert.equal(short[0].page, page);
  assert.equal(bodyQueries, 0);
  const all = await instance.search('/', '', 'heading', 2);
  assert.equal(all[1].page, page);
  assert.equal(bodyQueries, 1);
  assert.throws(() => adapter('upstream changed'), /接口已变化/);
});

test('production language configuration indexes both English terms and Chinese', async () => {
  const entry = require.resolve('@easyops-cn/docusaurus-search-local');
  const {buildIndex} = require(path.join(path.dirname(entry), 'utils/buildIndex'));
  const searchConfig = await fs.readFile(new URL('../config/search.ts', import.meta.url), 'utf8');
  const builder = await fs.readFile(new URL('./build_search_index.mjs', import.meta.url), 'utf8');
  for (const config of [searchConfig, builder]) assert.match(config, /language: \['en', 'zh'\]/);
  const generated = buildIndex([[{i: 1, t: 'SSRF 工资 workflow'}], [], [], [], []], {
    language: ['en', 'zh'], removeDefaultStopWordFilter: [], removeDefaultStemmer: false,
  });
  for (const term of ['ssrf', '工资', 'workflow']) {
    assert.equal(generated[0].index.search(term)[0]?.ref, '1', term);
  }
});
