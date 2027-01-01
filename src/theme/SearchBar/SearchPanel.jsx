import {applyTrailingSlash} from '@docusaurus/utils-common';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import {highlight} from '@site/src/utils/highlight';
import React, {useEffect, useMemo, useState} from 'react';
import {useHistory} from '@docusaurus/router';
import {featuredReading} from '@site/src/data/featuredReading';
import styles from './styles.module.css';

const recentKey = 'feei:recent-searches';
function recent() {
  try {
    return JSON.parse(localStorage.getItem(recentKey) || '[]').filter(q => typeof q === 'string').slice(0, 4);
  } catch { return []; }
}

export default function SearchPanel({text, input, close}) {
  const history = useHistory();
  const {siteConfig} = useDocusaurusContext();
  const [selected, select] = useState('');
  const [catalog, setCatalog] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [saved, setSaved] = useState([]);
  const query = text.trim();
  const full = '/search/?q=' + encodeURIComponent(query);
  useEffect(() => { select(''); }, [text]);
  useEffect(() => {
    setSaved(recent());
    import('./catalog').then(setCatalog).catch(() => setCatalog(false));
  }, []);
  useEffect(() => {
    if (!query || !catalog || chapters.length) return;
    const timer = setTimeout(() => catalog.searchHeadings().then(setChapters).catch(() => {}), 250);
    return () => clearTimeout(timer);
  }, [query, catalog, chapters.length]);

  const rows = useMemo(() => query ? (catalog ? catalog.matches(query, chapters) : []) : [
    ...saved.map(label => ({label, url: '/search/?q=' + encodeURIComponent(label), group: '最近搜索'})),
    ...featuredReading.map(({title, to}) => ({label: title, url: to, group: '推荐阅读'})),
  ], [query, catalog, chapters, saved]);
  const active = rows.findIndex(row => row.url === selected);
  useEffect(() => {
    if (active >= 0) document.getElementById('quick-hit-' + active)?.scrollIntoView({block: 'nearest'});
  }, [active]);

  function visit(url) {
    if (query) {
      try { localStorage.setItem(recentKey, JSON.stringify([query, ...saved.filter(q => q !== query)].slice(0, 4))); } catch {}
    }
    close();
    history.push(applyTrailingSlash(url, siteConfig));
  }
  function navigate(event) {
    if (event.isComposing) return;
    if (event.key === 'Enter' && (active >= 0 || query)) {
      event.preventDefault();
      visit(rows[active]?.url ?? full);
    } else if (rows.length && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? active + 1 : active < 0 ? -1 : active - 1;
      select(rows[(next + rows.length) % rows.length].url);
    }
  }
  useEffect(() => {
    const field = input.current;
    if (active >= 0) field.setAttribute('aria-activedescendant', 'quick-hit-' + active);
    field.addEventListener('keydown', navigate);
    return () => {
      field.removeEventListener('keydown', navigate);
      field.removeAttribute('aria-activedescendant');
    };
  });
  return <>
    <div className={styles.list} id="quick-results" role="listbox" aria-label="搜索建议">
      {rows.map(({label, url, chapter, group, kind, section}, i) => <React.Fragment key={url}>
        {group && group !== rows[i - 1]?.group && <div className={styles.label} role="presentation">{group}</div>}
        <button type="button" tabIndex={-1} role="option" id={'quick-hit-' + i} aria-selected={i === active}
          className={chapter ? styles.chapter : styles.row} onClick={() => visit(url)}>
          {chapter && <span aria-hidden="true">↳</span>}
          <span className={styles.hit}>
            <span>{highlight(label, query)}</span>
            {section && <small>{section}</small>}
          </span>
          {kind && kind !== section && <small>{kind}</small>}
        </button>
      </React.Fragment>)}
      {!rows.length && <div className={styles.label}>{catalog === null ? '正在加载…' : '暂无快速匹配，可继续搜索全文'}</div>}
    </div>
    {query && <button type="button" className={styles.full} onClick={() => visit(full)}>查看全部搜索结果 <span>↵</span></button>}
  </>;
}
