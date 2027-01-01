import fs from 'node:fs';
import path from 'node:path';
import {monogram} from '../src/utils/brand.mjs';
import {renderCardSvg} from './render_article_cards.mjs';
import sharp from 'sharp';
import createJiti from 'jiti';

const site = path.resolve(import.meta.dirname, '..');
const jiti = createJiti(import.meta.url);
const {featuredReading} = jiti(path.join(site, 'src/data/featuredReading.ts'));
const cards = [
  {id: 'feei', category: '吴飞飞 · Feei', shareLines: ['高等级的安全如何建设', '也记录生活'], shareSubtitle: '网络安全 · 人工智能安全 · 人生实践'},
  {id: 'security-system', category: '安全建设', shareLines: ['安全体系'], shareSubtitle: '从资产、风险、防护、响应到验证'},
  {id: 'ai-security', category: '人工智能安全', shareLines: ['人工智能安全'], shareSubtitle: '模型、工具与真实授权之间的边界'},
  {id: 'a-day-with-family', category: '生活片段', shareLines: ['珠珠最喜欢小船'], shareSubtitle: '一个和家人出门的普通周末'},
  ...featuredReading,
];
const folder = path.join(site, 'static/img/share');
fs.mkdirSync(folder, {recursive: true});
for (const card of cards) {
  const svg = await renderCardSvg({title: card.shareLines[0], lines: card.shareLines,
    description: card.shareSubtitle, section: card.category, slug: card.to ?? ''});
  fs.writeFileSync(path.join(folder, card.id + '.svg'), svg + '\n');
  await sharp(Buffer.from(svg)).png({palette: true, quality: 95}).toFile(path.join(folder, card.id + '.png'));
}
fs.writeFileSync(path.join(folder, '../feei-icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="FEEI">
  <rect width="64" height="64" rx="12" fill="#111111"/>
  <path transform="translate(18 11) scale(2.1)" d="${monogram}" fill="#ffffff"/>
</svg>
`);
console.log('已生成站点图标和 ' + cards.length + ' 张 1200 × 630 分享封面。');
