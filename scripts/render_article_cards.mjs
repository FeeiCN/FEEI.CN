import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import sharp from 'sharp';
import {wordmark, particleArc} from '../src/utils/brand.mjs';
import satori from 'satori';

const require = createRequire(import.meta.url);
const fonts = [400, 700].flatMap(weight => ['latin', 'chinese-simplified'].map(name => ({
  name, weight, style: 'normal',
  data: readFileSync(require.resolve('@fontsource/noto-sans-sc/files/noto-sans-sc-' + name + '-' + weight + '-normal.woff2')),
})));
const box = (style, ...children) => ({type: 'div', props: {style: {display: 'flex', boxSizing: 'border-box', ...style}, children}});
const width = 1200;
const height = 630;

const arc = particleArc().map((d, i) =>
  '<path stroke-linecap="round" stroke-width="' + (i + 1) + '" opacity="' + (.28 + i * .11) + '" d="' + d + '"/>').join('');
const signature = '<path transform="translate(76 57) scale(2.4)" d="' + wordmark + '" fill="#20332a"/>' +
  '<g transform="translate(822 119)" stroke="#496658" fill="none">' + arc + '</g>';

function excerpt(description) {
  const text = description.trim().split(/(?<=[。！？])/u)[0];
  if (text.length <= 32) return text;
  const phrase = text.slice(0, 32).replace(/[，、；：。].{0,16}$/, '');
  return phrase.length >= 14 && phrase.length < 32 ? phrase + '…' : '';
}

export async function renderCardSvg({title, description, section, slug, lines}) {
  const color = '#496658';
  const label = title.trim().replace(/([\u3400-\u9fff])(?=[a-zA-Z0-9])|([a-zA-Z0-9%])(?=[\u3400-\u9fff])/g, '$& ');
  const units = [...label].reduce((n, c) => n + (/^[\x00-\x7f]$/.test(c) ? 0.59 : 1), 0);
  const size = lines ? 72 : units <= 10 ? 78 : Math.max(38, Math.min(68, Math.floor(1460 / units)));
  const row = {width: '100%', justifyContent: 'space-between', alignItems: 'center'};
  const subtitle = lines ? description : excerpt(description);
  const card = box({
    width, height, flexDirection: 'column', justifyContent: 'space-between',
    padding: '55px 78px 53px 76px', background: '#f6f6f0',
    color: '#20332a', fontFamily: 'latin, chinese-simplified', lineHeight: 1.3, fontSize: 27,
  },
  box({...row, height: 52, justifyContent: 'flex-end'}, box({fontSize: 27, color}, section)),
  box({flexDirection: 'column', width: 770, marginTop: -12},
    ...(lines ?? [label]).map(line => box({fontSize: size, fontWeight: 700, lineHeight: 1.32, lineClamp: 3, wordBreak: 'break-word'}, line)),
    ...(subtitle ? [box({fontSize: 29, color, marginTop: 22, lineClamp: 2}, subtitle)] : [])),
  box({...row, borderTop: '2px solid #d1dad1', paddingTop: 28},
    box({fontSize: 26}, '吴飞飞 · Feei'), box({fontSize: 25, color}, 'feei.cn' + (slug.length < 52 ? slug : ''))));
  const svg = await satori(card, {width, height, fonts});
  return svg.replace('</svg>', signature + '</svg>');
}

export async function renderCard(card) {
  return sharp(Buffer.from(await renderCardSvg(card))).png({palette: true, quality: 95}).toBuffer();
}

export async function renderCards(cards, outDir, cacheDir) {
  await mkdir(cacheDir, {recursive: true});
  const version = createHash('sha256').update(await readFile(new URL(import.meta.url)));
  version.update(signature);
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
