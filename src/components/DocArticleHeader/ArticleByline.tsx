import Link from '@docusaurus/Link';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import styles from './styles.module.css';

const dates: Record<string, string> = require('@generated/home-records-plugin/default/articleDates.json');

function articleDate(date: string, published?: string) {
  const [year, month, day] = date.split('-');
  const monthDay = `${Number(month)}月${Number(day)}日`;
  return published?.startsWith(`${year}-`) ? monthDay : `${year}年${monthDay}`;
}

export function ArticleByline() {
  const {metadata, frontMatter} = useDoc();
  const {published_at, sidebar_badge, standard_source} = frontMatter as Record<string, unknown>;
  if (!metadata.source.startsWith('@site/docs/01-网络安全/') || standard_source || metadata.unlisted) return null;
  const talk = !!sidebar_badge && typeof sidebar_badge === 'object' && 'text' in sidebar_badge && sidebar_badge.text === '演讲';
  const published = typeof published_at === 'string' && /^\d{4}-\d\d-\d\d$/.test(published_at) ? published_at : '';
  const updated = dates[metadata.permalink];
  const incident = metadata.source.includes('/01-历史攻击事件/') && metadata.title.match(/^(\d{4}(?:[–—-]\d{4})?)年/);
  return <div className={styles.byline} data-reading-meta="">
    <Link to="/about/" rel="author">吴飞飞</Link>
    {incident && <span>{incident[1]} 年安全事件复盘</span>}
    {talk && <span>演讲原稿</span>}
    {published && <span><time dateTime={published} title="首次发布">{articleDate(published)}</time></span>}
    {!talk && updated && (!published || updated > published) &&
      <span><time dateTime={updated}>{articleDate(updated, published)}</time>更新</span>}
  </div>;
}
