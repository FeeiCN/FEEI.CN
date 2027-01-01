import {createHash} from 'node:crypto';
import {access, mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '..');
const folder = resolve(root, 'static/img/responsive');
const dimensionsOnly = process.argv.includes('--dimensions-only');
const manifest = dimensionsOnly ? resolve(root, 'plugins/mediaDimensions.json') : resolve(folder, 'manifest.json');
const docs = 'docs/01-网络安全/01-网络空间安全/';
const sources = process.argv.slice(2).filter(arg => arg !== '--dimensions-only');
if (!sources.length) sources.push(docs + '安全体系设计.md', docs + '03-安全体系/03-安全体系.md',
  docs + '01-安全威胁/01-历史攻击事件/01-历史攻击事件.md');
const sizes = [480, 960, 1440];
await mkdir(folder, {recursive: true});
const index = JSON.parse(await readFile(manifest, 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '{}';
  throw error;
}));
const paths = new Set();
for (const source of sources) {
  const markdown = await readFile(resolve(root, source), 'utf8');
  const pattern = dimensionsOnly
    ? /(?:!\[[^\]]*\]\(|<(?:img|Image)\b[^>]*?\bsrc=["'])(?:https:\/\/feei\.cn)?(\/media\/[^\s()"'<>]+\.(?:png|jpe?g|webp|gif))(?=[)"'\s])/gi
    : /!\[[^\]]*\]\((?:https:\/\/feei\.cn)?(\/media\/[^\s()]+\.(?:png|jpe?g|webp))\)/gi;
  for (const [, path] of markdown.matchAll(pattern)) {
    if (!path.includes('..') && !path.includes('\\')) paths.add(path);
  }
}

async function prepare(path) {
  const bytes = await readFile(resolve(root, 'static' + path)).catch(async error => {
    if (error.code !== 'ENOENT') throw error;
    const response = await fetch('https://feei.cn' + path, {redirect: 'error', signal: AbortSignal.timeout(20000)});
    if (!response.ok) throw new Error(path + ' ' + response.status);
    return Buffer.from(await response.arrayBuffer());
  });
  const image = sharp(bytes);
  const {width, height} = (await image.metadata()).autoOrient;
  if (dimensionsOnly) {
    const key = createHash('sha256').update(new URL(path, 'https://feei.cn').pathname).digest('hex').slice(0, 16);
    index[key] = [width, height];
    return;
  }
  const id = createHash('sha256').update('webp-v1').update(bytes).digest('hex').slice(0, 16);
  const widths = sizes.filter(size => size < width);
  if (!widths.length) return;
  for (const size of widths) {
    const output = resolve(folder, id + '-' + size + '.webp');
    if (await access(output).then(() => true, () => false)) continue;
    await image.clone().autoOrient().resize(size).webp({quality: 86, smartSubsample: true}).toFile(output);
  }
  index[path] = {id, width, height, widths};
}

const queue = [...paths];
await Promise.all(Array.from({length: 3}, async () => {
  while (queue.length) await prepare(queue.shift());
}));
const keys = Object.keys(index).sort();
const json = dimensionsOnly
  ? '{\n' + keys.map(key => '  "' + key + '": ' + JSON.stringify(index[key])).join(',\n') + '\n}'
  : JSON.stringify(Object.fromEntries(keys.map(key => [key, index[key]])), null, 2);
await writeFile(manifest, json + '\n');
console.log('已检查 ' + paths.size + ' 张插图，清单覆盖 ' + Object.keys(index).length + ' 张。');
