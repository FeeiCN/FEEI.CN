import {useDoc} from '@docusaurus/plugin-content-docs/client';
import styles from './styles.module.css';

export function ArticleByline() {
  const {metadata, frontMatter} = useDoc();
  const {sidebar_badge, standard_source} = frontMatter as Record<string, unknown>;
  if (!metadata.source.startsWith('@site/docs/01-网络安全/') || standard_source || metadata.unlisted) return null;
  const talk = !!sidebar_badge && typeof sidebar_badge === 'object' && 'text' in sidebar_badge && sidebar_badge.text === '演讲';
  const incident = metadata.source.includes('/01-历史攻击事件/') && metadata.title.match(/^(\d{4}(?:[–—-]\d{4})?)年/);
  if (!incident && !talk) return null;
  return <div className={styles.byline} data-reading-meta="">
    {incident && <span>{incident[1]} 年安全事件复盘</span>}
    {talk && <span>演讲原稿</span>}
  </div>;
}
