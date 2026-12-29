import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';

export function compactIndex(groups) {
  return groups.map(({documents, index}) => {
    const serialized = typeof index.toJSON === 'function' ? index.toJSON() : index;
    for (const [, posting] of serialized.invertedIndex) {
      for (const [field, references] of Object.entries(posting)) {
        if (field === '_index') continue;
        for (const metadata of Object.values(references)) {
          if (metadata.position) metadata.position = metadata.position.slice(0, 3);
        }
      }
    }
    return {documents, index: serialized};
  });
}

async function atomicWrite(file, content) {
  await fs.writeFile(`${file}.tmp`, content);
  await fs.rename(`${file}.tmp`, file);
}

async function writeShard(outDir, value) {
  const json = Buffer.from(JSON.stringify(value));
  const hash = createHash('sha256').update(json).digest('hex');
  const file = `search-index-assets/${hash}.json.gz`;
  const compressed = gzipSync(json, {level: 6});
  await atomicWrite(path.join(outDir, file), compressed);
  return {file, bytes: compressed.length, uncompressedBytes: json.length};
}

// Store each term with its original Lunr weights. Query vectors only need
// coordinates shared with the requested terms, including wildcard expansions.
async function writeBody(outDir, {index, documents}) {
  const {invertedIndex, fieldVectors, ...schema} = index;
  const byIndex = [];
  const rows = invertedIndex.map(([term, posting]) => {
    const row = [term, posting, []];
    byIndex[posting._index] = row;
    return row;
  });
  for (const [ref, vector] of fieldVectors) {
    for (let i = 0; i < vector.length; i += 2) {
      byIndex[vector[i]][2].push(Number(ref.slice(2)), vector[i + 1]);
    }
  }
  const terms = [];
  const parts = [];
  let start = 0;
  let size = 0;
  for (const [i, [term, , weights]] of rows.entries()) {
    terms.push([term, parts.length]);
    size += weights.length + 2;
    if (size >= 18000 || i === rows.length - 1) {
      parts.push((await writeShard(outDir, rows.slice(start, i + 1))).file);
      start = i + 1;
      size = 0;
    }
  }
  const blocks = new Map();
  for (const doc of documents) {
    const key = Math.floor(doc.i / 128);
    if (!blocks.has(key)) blocks.set(key, []);
    blocks.get(key).push(doc);
  }
  const texts = {};
  for (const [key, docs] of blocks) texts[key] = (await writeShard(outDir, docs)).file;
  return writeShard(outDir, {schema, terms, parts, texts});
}

export async function writeSearchIndex(outDir, groups) {
  const manifest = {version: 1, groups: [], uncompressedBytes: 0, compressedBytes: 0};
  const assets = path.join(outDir, 'search-index-assets');
  await fs.mkdir(assets, {recursive: true});
  for (const group of groups) {
    const shard = await writeShard(outDir, group);
    manifest.groups.push(shard);
    manifest.uncompressedBytes += shard.uncompressedBytes;
    manifest.compressedBytes += shard.bytes;
  }
  manifest.body = await writeBody(outDir, groups[4]);
  await atomicWrite(path.join(outDir, 'search-index.json'), JSON.stringify(groups));
  await atomicWrite(path.join(outDir, 'search-index-manifest.json'), JSON.stringify(manifest));
  return manifest;
}
