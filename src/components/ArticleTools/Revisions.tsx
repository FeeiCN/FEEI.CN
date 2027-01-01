import React, {useEffect, useState} from 'react';
import {diffArrays} from 'diff';
import styles from './styles.module.css';

type History = {lines: string[]; versions: {at: number; ids: number[]}[]};
const date = new Intl.DateTimeFormat('zh-CN', {dateStyle: 'medium', timeStyle: 'medium'});

export default function Revisions({slug, previousVisit}: {slug: string; previousVisit?: number}) {
  const [history, setHistory] = useState<History | null>();
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/article-history' + slug + '.json', {signal: controller.signal, cache: 'no-cache'})
      .then(response => {
        if (!response.ok) throw new Error('Missing history');
        return response.json();
      }).then((data: History) => {
        if (controller.signal.aborted) return;
        const last = data.versions.findIndex(version => version.at <= (previousVisit ?? 0));
        setFrom(last > 0 ? last : 1);
        setHistory(data);
      }).catch(() => { if (!controller.signal.aborted) setHistory(null); });
    return () => controller.abort();
  }, [slug, previousVisit]);
  if (!history) return <p role="status">{history === null ? '暂时无法读取版本，请稍后再试。' : '正在读取版本…'}</p>;
  const {versions, lines} = history;
  const last = versions.findIndex(version => version.at <= (previousVisit ?? 0));
  const changes = diffArrays(versions[from].ids, versions[to].ids).filter(item => item.added || item.removed);
  const count = (type: 'added' | 'removed') => changes.reduce((n, item) => n + (item[type] ? item.value.length : 0), 0);
  const options = versions.map(({at}, i) => <option key={i} value={i}>
    {date.format(at * 1000)}{i === 0 ? ' · 当前' : ''}{last === i ? ' · 上次阅读' : ''}
  </option>);
  return <>
    <div className={styles.controls}>
      <select aria-label="较早版本" value={from} onChange={e => setFrom(Number(e.target.value))}>{options.slice(to + 1)}</select>
      <span>至</span>
      <select aria-label="较新版本" value={to} onChange={e => setTo(Number(e.target.value))}>{options.slice(0, from)}</select>
    </div>
    <p className={styles.note} aria-live="polite">正文新增 {count('added')} 段，移除 {count('removed')} 段。仅展示当前仍公开的文字。</p>
    <div className={styles.changes} tabIndex={0} role="region" aria-label="正文变更">
      {changes.map((part, i) => {
        const visible = part.added ? part.value.filter(id => id < lines.length) : [];
        const hidden = part.value.length - visible.length;
        return <div key={i}>
          {hidden > 0 && <p className={styles.note}>{part.added ? '当时新增' : '移除'} {hidden} 段</p>}
          {visible.map((id, index) => <p className={styles.addition} key={index}>{lines[id]}</p>)}
        </div>;
      })}
      {!changes.length && <p>这两个版本的正文相同。</p>}
    </div>
  </>;
}
