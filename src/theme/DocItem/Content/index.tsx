import React, {useEffect, useRef, type ReactNode} from 'react';
import {copyArticle} from '@site/src/utils/copyArticle';
import clsx from 'clsx';
import {ThemeClassNames} from '@docusaurus/theme-common';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import Heading from '@theme/Heading';
import MDXContent from '@theme/MDXContent';
import type {Props} from '@theme/DocItem/Content';
import DocTitleWithIcon from '@site/src/components/DocTitleWithIcon';
import DocArticleHeader from '@site/src/components/DocArticleHeader';
import DailyRecordMeta from '@site/src/components/DailyRecordMeta';
import DailyRecordPhotos from '@site/src/components/DailyRecordPhotos';
import {getDocIcon} from '@site/src/utils/docIcons';
import styles from './styles.module.css';

function useSyntheticTitle(): string | null {
  const {metadata, frontMatter, contentTitle} = useDoc();
  const shouldRender = !frontMatter.hide_title && typeof contentTitle === 'undefined';
  if (!shouldRender) return null;
  return metadata.title;
}

function ReadingMode(): ReactNode {
  const {metadata} = useDoc();
  const permalink = metadata.permalink.replace(/\/$/, '');

  let label: string | null = null;
  let text: string | null = null;

  if (permalink === '/thinking' || permalink.endsWith('/thinking')) {
    label = '持续积累';
    text = '这是一组持续更新的思维卡片，不是一篇需要从头读到尾的文章。更适合按主题查阅，在遇到具体问题时回来调用。';
  } else if (permalink === '/commercial-ai' || permalink.endsWith('/commercial-ai')) {
    label = '参考资料';
    text = '先看开头的判断和选型顺序即可；后面的评测、模型、价格与产品信息是带日期的参考快照，需要做具体选择时再查。';
  }

  if (!label || !text) return null;

  return (
    <aside className={styles.readingMode} aria-label="阅读方式">
      <span className={styles.label}>{label}</span>
      <span>{text}</span>
    </aside>
  );
}

export default function DocItemContent({children}: Props): ReactNode {
  const article = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = article.current!;
    let timeout: number;
    let checked: HTMLAnchorElement | undefined;
    const links = root.querySelectorAll<HTMLAnchorElement>('.hash-link');
    links.forEach(link => {
      link.title = '复制章节链接';
      link.setAttribute('aria-label', '复制章节链接 ' + link.parentElement?.textContent?.trim());
    });
    async function copy(event: MouseEvent) {
      if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a.hash-link');
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      let message = '章节链接已复制';
      try { await navigator.clipboard.writeText(link.href); }
      catch { message = '复制失败，请长按或右键复制链接'; }
      if (!status.current || !root.contains(link)) return;
      checked?.removeAttribute('data-copied');
      checked = link;
      if (message === '章节链接已复制') link.dataset.copied = 'true';
      status.current.textContent = message;
      clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        checked?.removeAttribute('data-copied');
        if (status.current) status.current.textContent = '';
      }, 1800);
    }
    root.addEventListener('copy', copyArticle);
    root.addEventListener('click', copy, true);
    return () => {
      root.removeEventListener('copy', copyArticle);
      root.removeEventListener('click', copy, true);
      checked?.removeAttribute('data-copied');
      clearTimeout(timeout);
    };
  }, [children]);
  const syntheticTitle = useSyntheticTitle();
  const {frontMatter, metadata} = useDoc();
  const diary = typeof frontMatter.slug === 'string' && /^\/\d{4}-\d{2}-\d{2}\/?$/.test(frontMatter.slug);
  const icon = getDocIcon(frontMatter as Record<string, unknown>);

  return (
    <div ref={article} className={clsx(ThemeClassNames.docs.docMarkdown, 'markdown', styles.themeDocMarkdown)}
      data-security={metadata.source.startsWith('@site/docs/01-网络安全/') || undefined}>
      {syntheticTitle && (
        <DocArticleHeader>
          <Heading as="h1">
            <DocTitleWithIcon icon={icon}>{syntheticTitle}</DocTitleWithIcon>
          </Heading>
        </DocArticleHeader>
      )}
      {diary && <DailyRecordMeta />}
      <ReadingMode />
      <MDXContent>{children}</MDXContent>
      {diary && <DailyRecordPhotos />}
      <span ref={status} role="status" className={styles.feedback} />
    </div>
  );
}
