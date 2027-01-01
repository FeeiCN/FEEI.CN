import {useState} from 'react';
import Link from '@docusaurus/Link';
import styles from '@site/src/css/about.module.css';

type Talk = [date: string, venue: string, title: string, href?: string];

export default function Talks({entries}: {entries: Talk[]}) {
  const [publicOnly, setPublicOnly] = useState(false);
  const published = entries.filter(([, , , href]) => href);
  const years = new Map<string, Talk[]>();
  for (const talk of publicOnly ? published : entries) {
    const year = talk[0].slice(0, 4);
    if (!years.has(year)) years.set(year, []);
    years.get(year)!.push(talk);
  }
  return <>
    <div className={styles.filters} role="group" aria-label="演讲筛选">
      <button type="button" aria-pressed={!publicOnly} onClick={() => setPublicOnly(false)}>全部 {entries.length}</button>
      <button type="button" aria-pressed={publicOnly} onClick={() => setPublicOnly(true)}>公开材料 {published.length}</button>
    </div>
    {Array.from(years, ([year, talks]) => (
      <section key={year} className={styles.year}>
        <h2>{year}</h2>
        <div>{talks.map(([date, venue, title, href]) => (
          <div key={date + title} className={styles.talk}>
            {href ? <Link to={href}>{title} <span aria-hidden="true">{href.startsWith('/') ? '→' : '↗'}</span></Link> : <strong>{title}</strong>}
            <small><time dateTime={date}>{date.slice(5).replace('-', '.')}</time>{venue}</small>
          </div>
        ))}</div>
      </section>
    ))}
  </>;
}
