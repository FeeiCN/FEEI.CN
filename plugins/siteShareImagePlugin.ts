import {copyFile, mkdir} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Configuration} from 'webpack-dev-server';
import type {LoadContext, Plugin} from '@docusaurus/types';
import type {LoadedContent} from '@docusaurus/plugin-content-docs';
import {securityChapters} from '../config/securityChapters';
import {articleTools} from '../src/utils/articleTools';
import {siteShareImagePath} from '../src/utils/staticAssets';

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
        const year = doc.source.includes('/01-历史攻击事件/') && doc.title.match(/^(\d{4}(?:[—–-]\d{4})?)年/);
        const section = year ? '安全事件复盘 / ' + year[1] : security ? '高等级安全体系' : '人生系统';
        return [{
          cover, slug,
          title: typeof doc.frontMatter.share_title === 'string' ? doc.frontMatter.share_title : topic?.label ?? doc.title,
          description: typeof doc.frontMatter.share_subtitle === 'string' ? doc.frontMatter.share_subtitle : topic?.description ?? doc.description ?? '',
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
      await copyFile(join(outDir, 'img/share/feei.png'), outputPath);
    },
  };
}
