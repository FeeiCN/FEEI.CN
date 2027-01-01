import {mkdir, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Configuration} from 'webpack-dev-server';
import type {LoadContext, Plugin} from '@docusaurus/types';
import type {LoadedContent} from '@docusaurus/plugin-content-docs';
import {securityChapters} from '../config/securityChapters';
import {articleTools} from '../src/utils/articleTools';
import {siteShareImagePath} from '../src/utils/staticAssets';

// 1200 × 630 PNG based on the F mark in static/img/feei-icon.svg.
const shareImage = Buffer.from([
  'iVBORw0KGgoAAAANSUhEUgAABLAAAAJ2AQMAAAB1jukfAAAABlBMVEURERH/',
  '///YdsArAAAA9UlEQVR42u3ZIRUAIBAFwd8/FZFoABaBPME7ZhKs3wQAAAAA',
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB6WxeyZMmSJUuWLFmyZMmS',
  'JUuWLFmyZMmSJUuWLFmyZJVljTxGlixZsmTJkiVLlixZsmTJkiVLlixZsmTJ',
  'apx1mLJkyZIlS5YsWbJkyZIlS5YsWbJkyZIlS5YsWbJkFWYZd7JkyZIlS5Ys',
  'WbJkyZIlS5YsWbJkyZIlS5YsWbJkyZIlS5YsWbJkyZIlS5YsWbJkyZIlq1cW',
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/GgDv3HMZ22QApkAAAAASUVO',
  'RK5CYII=',
].join(''), 'base64');

export default function siteShareImagePlugin(context: LoadContext): Plugin {
  let cards: {title: string; section: string; description: string; cover: string; slug: string}[] = [];
  return {
    name: 'site-share-image',
    allContentLoaded({allContent}) {
      const content = allContent['docusaurus-plugin-content-docs']?.default as LoadedContent;
      cards = (content.loadedVersions.find(version => version.isLast)?.docs ?? []).flatMap(doc => {
        const {slug, cover, chapter, security} = articleTools(doc, doc.frontMatter);
        if (!cover) return [];
        const topic = securityChapters[chapter];
        const section = security ? '高等级安全体系' : '人生系统';
        return [{
          cover, slug, title: topic?.label ?? doc.title,
          description: topic?.description ?? doc.description ?? '',
          section: topic ? section + ' / ' + String(chapter + 1).padStart(2, '0') : section,
        }];
      });
    },
    configureWebpack(_config, isServer) {
      if (isServer || process.env.NODE_ENV !== 'development') return;
      return {
        devServer: {
          setupMiddlewares(middlewares) {
            middlewares.unshift({
              name: 'article-share-image',
              path: '/img/share/articles/',
              middleware(req: IncomingMessage, res: ServerResponse) {
                const slug = (req.url ?? '').split('?')[0];
                const card = cards.find(item => item.slug + '.png' === slug);
                if (!card) {
                  res.writeHead(404).end();
                  return;
                }
                void import('../scripts/render_article_cards.mjs')
                  .then(({renderCard}) => renderCard(card))
                  .then(bytes => res.writeHead(200, {'Content-Type': 'image/png'}).end(bytes))
                  .catch(() => res.writeHead(500).end());
              },
            });
            return middlewares;
          },
        } satisfies Configuration,
      };
    },
    async postBuild({outDir}) {
      const {renderCards} = await import('../scripts/render_article_cards.mjs');
      await renderCards(cards, outDir, join(context.siteDir, 'node_modules/.cache/feei-cards'));
      const outputPath = join(outDir, siteShareImagePath);
      await mkdir(dirname(outputPath), {recursive: true});
      await writeFile(outputPath, shareImage);
    },
  };
}
