import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// Rspack stores separate client and server generations. Keep the newest pair
// and all recent writes, even if the soft budget is temporarily exceeded.
export function pruneBuildCache(root, budgetKiB = 4 * 1024 * 1024) {
  const dir = path.join(root, 'rspack');
  if (!fs.existsSync(dir) || !fs.lstatSync(dir).isDirectory()) return;
  const size = file => Number(execFileSync('du', ['-sk', file], {encoding: 'utf8'}).split(/\s+/)[0]);
  let total = size(dir);
  console.log(`[build-cache] rspack_kib=${total}`);
  if (total <= budgetKiB) return;
  const generations = fs.readdirSync(dir, {withFileTypes: true})
    .filter(entry => entry.isDirectory() && /^[0-9a-f]{16}$/.test(entry.name))
    .map(entry => {
      const file = path.join(dir, entry.name);
      const meta = path.join(file, 'storage_meta');
      return {file, updated: fs.statSync(fs.existsSync(meta) ? meta : file).mtimeMs};
    }).sort((a, b) => a.updated - b.updated);
  for (const {file, updated} of generations.slice(0, -2)) {
    if (total <= budgetKiB || Date.now() - updated < 7 * 86400000) break;
    const removed = size(file);
    fs.rmSync(file, {recursive: true});
    total -= removed;
    console.log(`[build-cache] evicted=${path.basename(file)} freed_kib=${removed}`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  pruneBuildCache(process.argv[2]);
}
