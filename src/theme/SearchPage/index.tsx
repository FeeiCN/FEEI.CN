import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useHistory, useLocation} from '@docusaurus/router';
import {revisions} from '@site/src/utils/docRevisions';
import useIsBrowser from '@docusaurus/useIsBrowser';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import {searchByWorker} from '@easyops-cn/docusaurus-search-local/dist/client/client/theme/searchByWorker';
import {normalizeTitle, pageKey} from '@site/src/utils/searchTitles';
import {groupResults, titleHits, type Hit} from './results';
import styles from './styles.module.css';

const updatedAtByPermalink = Object.fromEntries(Object.entries(revisions).map(([url, entry]) => [url, entry.updatedAt]));
const limit = 100;
const titles: Hit['document'][] = require('@generated/home-records-plugin/default/titles.json');
const catalog = new Map(titles.map(doc => [pageKey(doc.u), doc]));
const positions = new Map<string, {top: number; expanded: string[]}>();

function highlight(text: string, query: string, excerpt = false) {
  const start = text.toLowerCase().indexOf(query.toLowerCase());
  if (excerpt) {
    const offset = Math.max(0, start - 38);
    text = (offset ? '…' : '') + text.slice(offset, offset + 140) + (text.length > offset + 140 ? '…' : '');
  }
  if (!excerpt && query && normalizeTitle(text) === normalizeTitle(query)) return <mark>{text}</mark>;
  if (start < 0 || !query) return text;
  const parts = text.split(new RegExp('(' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'));
  return parts.map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part);
}

function Loading() {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return <div role="status">正在搜索…{delayed && <div aria-hidden className={styles.skeleton}><i /><i /><i /></div>}</div>;
}

export default function SearchPage() {
  const location = useLocation();
  const history = useHistory();
  const params = new URLSearchParams(useIsBrowser() ? location.search : '');
  const input = params.get('q') ?? '';
  const query = input.trim();
  const sort = ['newest', 'oldest'].includes(params.get('sort') ?? '') ? params.get('sort')! : 'relevance';
  const key = location.key ?? location.search;
  const [response, setResponse] = useState<{query: string; hits?: Hit[]}>();
  const preview = response?.query !== query;
  const hits = useMemo(() => {
    if (!query || (preview ? positions.has(key) : !response?.hits)) return;
    const matches = titleHits(titles, query, limit, preview ? undefined : response?.hits);
    if (!preview || matches.length) return matches;
  }, [preview, query, response, key]);
  const groups = useMemo(() => groupResults(hits ?? [], updatedAtByPermalink, sort, catalog), [hits, sort]);
  const section = useRef<HTMLElement>(null);

  function update(name: string, value: string) {
    if (value) params.set(name, value);
    else params.delete(name);
    history.replace({pathname: location.pathname, search: params.toString()});
  }

  useEffect(() => {
    if (!query) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const matches = await searchByWorker('/', '', query, limit);
        if (active) setResponse({query, hits: matches});
      } catch {
        if (active) setResponse({query});
      }
    }, 160);
    return () => {active = false; clearTimeout(timer);};
  }, [query]);

  useEffect(() => {
    const saved = positions.get(key);
    if (preview || !saved || !hits || !section.current) return;
    section.current.querySelectorAll('details').forEach(item => {
      item.open = saved.expanded.includes(item.dataset.url ?? '');
    });
    const frame = requestAnimationFrame(() => {
      window.scrollTo({top: saved.top, behavior: 'instant'});
      positions.delete(key);
    });
    return () => cancelAnimationFrame(frame);
  }, [hits, key, preview]);

  function remember(event: React.MouseEvent) {
    if (!(event.target instanceof Element) || !event.target.closest('a') || event.metaKey || event.ctrlKey) return;
    const expanded = Array.from(section.current!.querySelectorAll('details[open]'), item => item.getAttribute('data-url')!);
    positions.set(key, {top: window.scrollY, expanded});
    if (positions.size > 20) positions.delete(positions.keys().next().value!);
  }

  return (
    <Layout title={query ? `“${query}”的搜索结果` : '搜索文档'}>
      <Head><meta name="robots" content="noindex, follow" /></Head>
      <main className={styles.page}>
        <h1>{query ? `“${query}”的搜索结果` : '搜索文档'}</h1>
        <input className={styles.input} type="search" name="q" aria-label="搜索文档" placeholder="输入关键词"
          value={input} onChange={event => update('q', event.target.value)} />
        {query && (process.env.NODE_ENV !== 'production' ? <p>请在生产构建中生成搜索索引后查看结果。</p>
          : preview && !hits ? <Loading />
          : !hits ? <p role="alert">搜索暂时不可用。<button onClick={() => window.location.reload()}>重新加载并重试</button></p>
          : !hits.length ? <p role="status">没有找到匹配的文章，试试更短的关键词。</p>
          : <>
            <div className={styles.toolbar}>
              <span role="status">{groups.length} 篇文章 · {hits.length === limit ? '前 ' : ''}{hits.length} 处匹配{preview && ' · 正在搜索全文…'}</span>
              <label data-search-sort>排序
                <select aria-label="搜索结果排序" value={sort} onChange={event => update('sort', event.target.value === 'relevance' ? '' : event.target.value)}>
                  <option value="relevance">相关性</option><option value="newest">最新</option><option value="oldest">最早</option>
                </select>
              </label>
            </div>
            <section ref={section} onClickCapture={remember} aria-label="搜索结果">
              {groups.map(group => {
                const chapters = Array.from(group.chapters, ([hash, title]) =>
                  <Link key={hash} to={group.url + hash}>{highlight(title, query)}</Link>);
                return (
                  <article key={group.url}>
                    <h2><Link to={group.url}>{highlight(group.title, query)}</Link></h2>
                    <div className={styles.meta}>{[group.kind, group.breadcrumb, group.updated ? new Date(group.updated + 28800000).toISOString().slice(0, 10) + ' 更新' : ''].filter(Boolean).join(' · ')}</div>
                    {group.summary && <p>{highlight(group.summary, query, true)}</p>}
                    {chapters.length > 0 && <div className={styles.chapters}>
                      {chapters.slice(0, 2)}
                      {chapters.length > 2 && <details data-url={group.url}>
                        <summary>另有 {chapters.length - 2} 个匹配章节</summary>{chapters.slice(2)}
                      </details>}
                    </div>}
                  </article>
                );
              })}
            </section>
          </>)}
      </main>
    </Layout>
  );
}
