import {useEffect, useState} from 'react';
import Link from '@docusaurus/Link';
import {useLocation} from '@docusaurus/router';
import type {Props} from '@theme/NotFound/Content';
import {particleArc} from '@site/src/utils/brand.mjs';
import {pageKey, type SearchTitle} from '@site/src/utils/searchTitles';
import styles from './styles.module.css';

const arc = particleArc();

function keywords(path: string) {
  try {
    return decodeURIComponent(path).toLowerCase().replace(/\.(html?|mdx?)$/i, '')
      .split(/[/_.\s-]+/u).filter(t => t.length >= 2 && !/^(?:\d+|www|old|html|index|cn|docs?|page|blog)$/.test(t)).slice(-5);
  }
  catch { return []; }
}

export default function NotFoundContent({className}: Props) {
  const {pathname} = useLocation();
  const [suggestions, setSuggestions] = useState<SearchTitle[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => {
    let active = true;
    const terms = keywords(pathname);
    setQuery(terms.join(' '));
    setSuggestions([]);
    if (terms.length) void import('@site/src/theme/SearchBar/catalog').then(({searchCatalog: docs}) => {
      if (!active) return;
      const matches = (docs as SearchTitle[]).map(doc => {
        const words = keywords(doc.u);
        const weight = terms.reduce((n, term) => n + (words.includes(term) ? 2 :
          doc.t.toLowerCase().includes(term) ? 1 : 0), 0);
        return {weight, doc};
      }).filter(({doc, weight}) => weight && pageKey(doc.u) !== pageKey(pathname))
        .sort((a, b) => b.weight - a.weight).slice(0, 3);
      setSuggestions(matches.map(({doc}) => doc));
    }).catch(() => {});
    return () => { active = false; };
  }, [pathname]);
  return <main className={className}>
    <section className={styles.missing}>
      <svg viewBox="0 0 355 390" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        {arc.map((d, i) => <path key={i} d={d} strokeWidth={i + 1} opacity={.3 + i * .1} />)}
      </svg>
      <small>FEEI.CN　/　404</small>
      <h1>没找到这个页面</h1>
      {suggestions.length > 0 && <><p>和这个地址相关的内容</p>
        <ul>{suggestions.map(doc => <li key={doc.u}><Link to={doc.u}>{doc.t}</Link></li>)}</ul></>}
      <nav><Link to="/">回到首页</Link>
        <Link to={query ? '/search/?q=' + encodeURIComponent(query) : '/search/'}>站内搜索 →</Link></nav>
    </section>
  </main>;
}
