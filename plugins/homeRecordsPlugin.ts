import {buildUpdates} from './updates';
import {articleHistories} from './articleHistory';
import {articleTools} from '../src/utils/articleTools';
import {pinyin} from 'pinyin-pro';
import {addTrailingSlash} from '@docusaurus/utils-common';
import {securityChapters} from '../config/securityChapters';
import {collectReferencePages} from './rehypeComplianceReferences';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {measureRecord, type RecordMetrics} from '../src/components/annualCalendarMetrics';
import type {LoadContext, Plugin} from '@docusaurus/types';
import type {DocMetadata, LoadedContent} from '@docusaurus/plugin-content-docs';
import type {Compiler} from 'webpack';
import type {DocMetadataMap} from './docMtimePlugin';

export type HomeRecord = {date: string; title: string; to: string; location?: string; metrics?: RecordMetrics};
export type HomeAnnualReview = {year: string; title: string; to: string};

const topics = new Set(['/security-engineering', ...securityChapters.map(chapter => chapter.slug)]);

function isSiteRule(doc: DocMetadata) {
  const badge = doc.frontMatter.sidebar_badge;
  return doc.source.startsWith('@site/docs/05-吴飞飞/01-关于/关于FEEI.CN/SKILL/')
    || Boolean(badge && typeof badge === 'object' && 'text' in badge && badge.text === 'SKILL');
}

function validPublicationDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00+08:00`);
  return Number.isFinite(timestamp)
    && new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10) === value
    && timestamp <= Date.now();
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => ({'<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'}[character]!));
}

export default function homeRecordsPlugin(context: LoadContext): Plugin {
  let feedXml = '';
  const histories = new Map<string, string>();
  return {
    name: 'home-records-plugin',
    async allContentLoaded({allContent, actions}) {
      const content = allContent['docusaurus-plugin-content-docs']?.default as LoadedContent | undefined;
      const docMetadata = allContent['doc-mtime-plugin']?.default as DocMetadataMap | undefined;
      const docs = (content?.loadedVersions.find((version) => version.isLast)?.docs ?? [])
        .filter((doc) => !doc.unlisted && !doc.draft);
      const updates = buildUpdates(context.siteDir, docs);
      const commits = new Map<string, boolean>();
      for (const row of updates) commits.set(row.sha, !!commits.get(row.sha) || row.priority === 1);
      const start = [...commits.keys()][12];
      const split = start ? updates.findIndex(row => row.sha === start) : updates.length;
      await actions.createData('updatesSeen.json', [...commits].slice(0, 150).map(([sha, important]) => [sha.slice(0, 12), important]));
      await actions.createData('updates.json', {
        publications: updates.filter(row => row.run && row.to).map(({run, title, to, diff}) => ({run, title, to, diff})),
        rows: updates.slice(0, split), total: updates.length, groups: commits.size,
        domains: [...new Set(updates.map(row => row.domain))],
        tasks: [...new Set(updates.map(row => row.task))],
      });
      await actions.createData('updatesArchive.json', updates.slice(split));
      histories.clear();
      const articles = docs.flatMap(doc => {
        const {history, slug} = articleTools(doc, doc.frontMatter);
        return history ? [{source: doc.source, slug}] : [];
      });
      const records = articleHistories(context.siteDir, articles.map(doc => doc.source), process.env.FEEI_SSG_STATE);
      for (const {source, slug} of articles) {
        const data = records[source]?.data;
        if (data) histories.set(slug, data);
      }
      await actions.createData('historyPaths.json', [...histories.keys()]);
      const dailyRecords: HomeRecord[] = docs
        .filter((doc) => /^\/\d{4}-\d{2}-\d{2}\/?$/.test(doc.slug)
          && doc.source.startsWith('@site/docs/05-吴飞飞/02-年度总结/'))
        .map((doc) => ({
          date: doc.slug.replace(/^\//, '').replace(/\/$/, ''),
          metrics: measureRecord(readFileSync(path.resolve(context.siteDir, doc.source.replace(/^@site\//, '')), 'utf8')),
          title: doc.title,
          to: doc.permalink,
          location: typeof doc.frontMatter.location === 'string' ? doc.frontMatter.location : undefined,
        }))
        .sort((first, second) => second.date.localeCompare(first.date));
      const currentYear = new Date(Date.now() + 8 * 60 * 60 * 1000).getUTCFullYear();
      const annualReviews: HomeAnnualReview[] = docs
        .filter((doc) => doc.source.startsWith('@site/docs/05-吴飞飞/02-年度总结/'))
        .flatMap((doc) => {
          const match = /^(\d{4})\s*年度总结[：:]\s*(.+)$/.exec(doc.title);
          if (!match || Number(match[1]) >= currentYear) return [];
          return [{year: match[1], title: match[2], to: doc.permalink}];
        })
        .sort((first, second) => second.year.localeCompare(first.year))
        .slice(0, 3);
      const revisions = Object.fromEntries((content?.loadedVersions.find(version => version.isLast)?.docs ?? [])
        .map(doc => [doc.permalink, docMetadata?.[doc.source]]));
      const annualLinks = docs.map(doc => doc.permalink).filter(url => url.startsWith('/annual-review/'));
      await Promise.all([
        process.env.FEEI_SSG_STATE && actions.createData('references.json', collectReferencePages()),
        actions.createData('revisions.json', revisions),
        actions.createData('titles.json', docs.map(doc => {
          const topic = topics.has(doc.slug.replace(/\/$/, '')) || doc.frontMatter.sidebar_label?.endsWith('专题导读');
          const syllables = pinyin(doc.title, {toneType: 'none', type: 'array', nonZh: 'consecutive'})
            .map(part => part.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);
          const py = syllables.join('');
          const initials = syllables.map(word => word[0]).join('');
          const parent = doc.source.split('/').at(-2)?.replace(/^\d+-/, '');
          const section = parent === '历史攻击事件' ? '安全事件复盘'
            : parent && parent !== 'docs' && parent !== doc.title ? parent : undefined;
          return {t: doc.title, u: doc.permalink, section, py, initials, kind: isSiteRule(doc) ? '站点规则' : topic ? '专题' : undefined};
        })),
        actions.createData('diary.json', {dailyRecords, annualLinks}),
      ]);
      actions.setGlobalData({annualReviews});

      const siteUrl = context.siteConfig.url;
      const feedUrl = new URL(`${context.siteConfig.baseUrl}rss.xml`, siteUrl).href;
      const entries = docs
        .filter((doc) => {
          return !isSiteRule(doc)
            && typeof doc.frontMatter.published_at === 'string';
        })
        .map((doc) => ({
          date: String(doc.frontMatter.published_at ?? ''),
          title: doc.title,
          description: doc.description,
          url: new URL(addTrailingSlash(doc.permalink), siteUrl).href,
        }))
        .filter((doc) => validPublicationDate(doc.date))
        .sort((first, second) => second.date.localeCompare(first.date) || first.url.localeCompare(second.url))
        .slice(0, 100);
      // Keep existing item IDs stable for subscribers when canonical URLs change.
      const items = entries.map((entry) => `<item><title>${escapeXml(entry.title)}</title><link>${escapeXml(entry.url)}</link><guid isPermaLink="true">${escapeXml(entry.url.replace(/\/$/, ''))}</guid><description>${escapeXml(entry.description)}</description><pubDate>${new Date(`${entry.date}T00:00:00+08:00`).toUTCString()}</pubDate></item>`).join('\n');
      feedXml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>吴飞飞 · 网络安全与人生系统</title><link>${escapeXml(siteUrl)}</link><description>安全研究、人生实践与日常记录的新文章。按首次发布日期排序，不固定更新频率。</description><language>zh-CN</language><atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml"/>${items}</channel></rss>`;
    },
    configureWebpack(_config, isServer) {
      if (isServer) return;
      return {
        plugins: [{
          apply(compiler: Compiler) {
            compiler.hooks.thisCompilation.tap('home-records-feed', (compilation) => {
              compilation.hooks.processAssets.tap({name: 'home-records-feed', stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL}, () => {
                for (const [slug, data] of histories) {
                  compilation.emitAsset('article-history' + slug + '.json', new compiler.webpack.sources.RawSource(data));
                }
                compilation.emitAsset('rss.xml', new compiler.webpack.sources.RawSource(feedXml));
              });
            });
          },
        }],
      };
    },
    injectHtmlTags() {
      return {headTags: [{tagName: 'link', attributes: {rel: 'alternate', type: 'application/rss+xml', title: '吴飞飞 · 网络安全与人生系统', href: `${context.siteConfig.baseUrl}rss.xml`}}]};
    },
  };
}
