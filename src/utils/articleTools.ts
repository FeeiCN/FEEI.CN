import {featuredForPath} from '../data/featuredReading';
import {securityChapters} from '../../config/securityChapters';

export function articleTools(doc: {source: string; permalink: string; unlisted?: boolean; draft?: boolean},
  frontMatter: {published_at?: unknown; image?: unknown; draft?: unknown; unlisted?: unknown}) {
  const slug = doc.permalink.replace(/\/$/, '');
  const chapter = securityChapters.findIndex(item => item.slug === slug);
  const security = doc.source.startsWith('@site/docs/01-网络安全/');
  const article = !doc.unlisted && !doc.draft && !frontMatter.draft && !frontMatter.unlisted
    && (security || doc.source.startsWith('@site/docs/02-人生系统/'))
    && doc.source.endsWith('.md') && /^\/[a-z0-9][a-z0-9_/-]*$/i.test(slug);
  const featured = featuredForPath(slug);
  const cover = article && !featured && !frontMatter.image ? '/img/share/articles' + slug + '.png' : undefined;
  const history = article && security && (chapter >= 0 || Boolean(frontMatter.published_at));
  return {slug, chapter, cover, history, featured, security};
}
