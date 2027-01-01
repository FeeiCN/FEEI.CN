import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import sharp from 'sharp';
import satori from 'satori';

const require = createRequire(import.meta.url);
const fonts = [400, 700].flatMap(weight => ['latin', 'chinese-simplified'].map(name => ({
  name, weight, style: 'normal',
  data: readFileSync(require.resolve('@fontsource/noto-sans-sc/files/noto-sans-sc-' + name + '-' + weight + '-normal.woff2')),
})));
const box = (style, ...children) => ({type: 'div', props: {style: {display: 'flex', boxSizing: 'border-box', ...style}, children}});
const width = 1200;
const height = 630;

export async function renderCard({title, description, section, slug}) {
  const color = '#496658';
  const label = title.trim();
  const units = [...label].reduce((n, c) => n + (/^[\x00-\x7f]$/.test(c) ? 0.62 : 1), 0);
  const size = units <= 10 ? 96 : units <= 14 ? 70 : Math.max(36, Math.min(66, Math.floor(1880 / units)));
  const row = {width: '100%', justifyContent: 'space-between', alignItems: 'center'};
  const card = box({
    width, height, flexDirection: 'column', justifyContent: 'space-between',
    padding: '55px 84px 53px 76px', borderLeft: '12px solid ' + color, background: '#f6f6f0',
    color: '#20332a', fontFamily: 'latin, chinese-simplified', lineHeight: 1.3, fontSize: 27,
  },
  box(row, box({fontSize: 40, letterSpacing: -1.8, fontWeight: 700}, 'FEEI'), box({fontSize: 26, color}, section)),
  box({flexDirection: 'column', marginTop: -12, width: '100%'},
    box({fontSize: size, fontWeight: 700, lineHeight: 1.32, lineClamp: 3, wordBreak: 'break-all'}, label),
    box({fontSize: 32, color, marginTop: 20, lineClamp: 2}, description)),
  box({...row, borderTop: '2px solid #d1dad1', paddingTop: 28},
    box({fontSize: 26}, '吴飞飞 · Feei'), box({fontSize: 25, color}, 'feei.cn' + (slug.length < 52 ? slug : ''))));
  const svg = await satori(card, {width, height, fonts});
  return sharp(Buffer.from(svg)).png({palette: true, quality: 95}).toBuffer();
}

export async function renderCards(cards, outDir, cacheDir) {
  await mkdir(cacheDir, {recursive: true});
  const version = createHash('sha256').update(await readFile(new URL(import.meta.url)));
  for (const {data} of fonts) version.update(data);
  const queue = [...cards];
  await Promise.all(Array.from({length: 3}, async () => {
    while (queue.length) {
      const card = queue.shift();
      const id = version.copy().update(JSON.stringify(card)).digest('hex');
      const cached = join(cacheDir, id + '.png');
      const dest = join(outDir, card.cover);
      await mkdir(dirname(dest), {recursive: true});
      try { await copyFile(cached, dest); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        const image = await renderCard(card);
        await Promise.all([writeFile(cached, image), writeFile(dest, image)]);
      }
    }
  }));
}
