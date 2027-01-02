import React, {useEffect, useState} from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import {useHistory, useLocation} from '@docusaurus/router';
import RunHistory from '../components/RunHistory';
import ActivityDashboard from '../components/ActivityDashboard';
import {articleKey, beijing, mark, runKey, useActivity, useMarker} from '../utils/activity';
import type {Update} from '../../plugins/updates';
import styles from './updates.module.css';

const {rows, total, groups, domains, tasks, publications} = require('@generated/home-records-plugin/default/updates.json') as {
  rows: Update[]; total: number; groups: number; domains: string[]; tasks: string[];
  publications: Pick<Update, 'run' | 'title' | 'to' | 'diff'>[];
};
const repo = 'https://github.com/FeeiCN/FEEI.CN';
const views = [['today', '今日概览'], ['knowledge', '知识更新'], ['tasks', '任务全景'], ['errors', '异常处理'], ['runs', '运行历史']];
const filters = [
  ['domain', '领域', domains], ['task', '任务', ['自动研究', ...tasks]],
  ['kind', '类型', ['新增', '修改', '纠错', '删除']],
] as const;

function Entry({row}: {row: Update}) {
  const commit = repo + '/commit/' + row.sha;
  return <div className={styles.item}>
    <h3>{row.to ? <Link to={row.to}>{row.title}</Link> : row.title}</h3>
    {row.brief ? <dl className={styles.brief}>{row.brief.map((v, i) => <React.Fragment key={i}>
      <dt>{['更新缘由', '核心发现', '值得留意'][i]}</dt><dd>{v}</dd>
    </React.Fragment>)}</dl> : <>
      {row.excerpt && <p>{row.excerpt}</p>}
      {row.caution && <p className={styles.hint}>判断边界 · {row.caution}</p>}
    </>}
    <div className={styles.links}>
      <a href={commit + '#diff-' + row.diff}>查看差异（+{row.added} / −{row.removed} 行）</a>
      {row.run && <a href={repo + '/actions/runs/' + row.run}>任务记录</a>}
    </div>
    {!!row.sources?.length && <details>
      <summary>新增参考资料（{row.sources.length}）</summary>
      <ul>{row.sources.map(([url, name]) => <li key={url}><a href={url}>{name}</a></li>)}</ul>
    </details>}
  </div>;
}

function batches(items: Update[]) {
  const byCommit = new Map<string, Update[]>();
  for (const row of items) {
    if (!byCommit.has(row.sha)) byCommit.set(row.sha, []);
    byCommit.get(row.sha)!.push(row);
  }
  return [...byCommit.values()];
}

function Batch({items, unread}: {items: Update[]; unread?: boolean}) {
  const row = items[0];
  const lead = items.find(r => r.kind === '新增') || items.find(r => r.brief);
  const detail = items.filter(r => r !== lead || items.length === 1).map(r => <Entry key={r.diff} row={r}/>);
  const compact = items.every(r => r.priority === 3);
  const multiple = items.length > 1;
  return <article className={styles.entry}>
    <div className={styles.meta}>
      <time dateTime={row.date + '+08:00'}>{row.date.replace('T', ' ')}</time>
      <strong>{compact ? '日常维护' : [...new Set(items.map(r => r.kind))].join('、')}</strong>
      <span>{row.task}</span>{unread && <b>未读</b>}
      <a href={repo + '/commit/' + row.sha}>查看提交</a>
    </div>
    {lead && multiple && <Entry row={lead}/>}
    {multiple || compact ? <details className={styles.batch}>
      <summary>{row.subject} · {lead && multiple ? '另 ' : ''}{detail.length} 篇</summary>{detail}
    </details> : <>
      {detail}
      {row.subject !== '更新' + row.task && row.subject !== row.title && !row.brief && <p className={styles.hint}>{row.subject}</p>}
    </>}
  </article>;
}

function Knowledge({query}: {query: URLSearchParams}) {
  const history = useHistory();
  const [all, setAll] = useState(rows);
  const [limit, setLimit] = useState(12);
  const [failed, setFailed] = useState(false);
  const seen = useMarker(articleKey);
  const active = [...filters.map(([k]) => k), 'date', 'unread'].some(k => query.has(k));
  const loading = all.length < total && (active || limit > 12 || (!!seen && !all.some(r => r.sha === seen)));
  useEffect(() => {
    if (loading && !failed) import('../utils/updatesArchive').then(m => setAll(rows.concat(m.default))).catch(() => setFailed(true));
  }, [loading, failed]);
  const boundary = seen ? all.findIndex(r => r.sha === seen) : 0;
  const unread = new Set(all.slice(0, boundary < 0 ? all.length : boundary).filter(r => r.priority === 1).map(r => r.sha));
  const results = batches(all.filter(r => (!query.has('unread') || unread.has(r.sha)) &&
    r.date.startsWith(query.get('date') || '') && filters.every(([key]) => {
      const value = query.get(key);
      return !value || (key === 'task' && value === 'auto' ? !!r.run : r[key] === value);
    })));
  const count = active ? results.length : groups;
  function change(name?: string, value?: string) {
    const params = new URLSearchParams(name ? query : '');
    params.set('view', 'knowledge');
    if (name && value) params.set(name, value === '自动研究' ? 'auto' : value);
    else if (name) params.delete(name);
    history.replace({pathname: '/updates/', search: params.toString()});
    setLimit(12);
  }
  return <>
    <div className={styles.filters}>
      {filters.map(([key, label, values]) => <label key={key}>{label}
        <select value={query.get(key) === 'auto' ? '自动研究' : query.get(key) || ''} onChange={e => change(key, e.target.value)}>
          <option value="">全部{label}</option>{values.map(v => <option key={v}>{v}</option>)}
        </select>
      </label>)}
      <label>日期<input type="date" value={query.get('date') || ''} onChange={e => change('date', e.target.value)}/></label>
    </div>
    <div className={styles.bar}>
      <span role="status">{loading ? failed ? '加载失败' : '正在加载…' : '共 ' + count + ' 批更新'}</span>
      {loading && failed && <button onClick={() => setFailed(false)}>重试</button>}
      {active && <button onClick={() => change()}>清除筛选</button>}
      {seen && <label><input type="checkbox" checked={query.has('unread')} onChange={e => change('unread', e.target.checked ? '1' : '')}/> 只看未读（{unread.size}）</label>}
    </div>
    {results.slice(0, limit).map(items => <Batch key={items[0].sha} items={items} unread={unread.has(items[0].sha)}/>)}
    {!loading && !count && <p className={styles.empty}>没有符合条件的更新。</p>}
    {!loading && count > limit && <button className={styles.more} onClick={() => setLimit(limit + 12)}>加载更多</button>}
  </>;
}

function Highlights({day}: {day: string}) {
  const [data, setData] = useState(rows);
  const [incomplete, setIncomplete] = useState(false);
  useEffect(() => {
    if (rows.length < total && rows.at(-1)?.date.startsWith(day)) {
      import('../utils/updatesArchive').then(m => setData(rows.concat(m.default))).catch(() => setIncomplete(true));
    }
  }, [day]);
  const today = batches(data.filter(r => r.date.startsWith(day)));
  const important = today.filter(batch => batch.some(r => r.priority === 1));
  const other = today.filter(batch => !important.includes(batch));
  return <>
    <h2>新增与重要修订 <Link to="/updates/?task=auto">只看自动研究 →</Link></h2>
    {incomplete && <p role="alert">部分历史未加载，<Link to="/updates/?view=knowledge">查看知识更新</Link></p>}
    {important.map(batch => <Batch key={batch[0].sha} items={batch}/>)}
    {!important.length && <p className={styles.hint}>今天暂无新增或重要修订。<Link to="/updates/?view=knowledge">查看最近更新</Link></p>}
    {!!other.length && <details className={styles.fold}><summary>其他修订和日常维护 · {other.length} 批</summary>
      {other.map(batch => <Batch key={batch[0].sha} items={batch}/>)}</details>}
  </>;
}

export default function Updates() {
  const query = new URLSearchParams(useLocation().search);
  const view = query.get('view') || (['task', 'date', 'kind', 'domain', 'unread'].some(key => query.has(key)) ? 'knowledge' : 'today');
  const [day, setDay] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => setMessage(''), [view]);
  const {feed, failed, retry} = useActivity(view !== 'runs' && view !== 'knowledge');
  useEffect(() => {
    try {
      if (rows[0] && !localStorage.getItem(articleKey)) mark(articleKey, rows[0].sha);
      if (!localStorage.getItem(runKey)) mark(runKey, '1970-01-01T00:00:00Z');
    } catch { /* 阅读无需本地存储。 */ }
    const tick = () => setDay(beijing(new Date().toISOString()).slice(0, 10));
    tick();
    const timer = setInterval(tick, 60000);
    return () => clearInterval(timer);
  }, []);
  function markRead() {
    try {
      if (view !== 'errors' && rows.length) mark(articleKey, rows[0].sha);
      if (feed && view !== 'knowledge') mark(runKey, feed.rows.reduce((s, r) => r.updated > s ? r.updated : s, ''));
      setMessage('已标记，位置保存在当前浏览器。');
    } catch {setMessage('浏览器不允许保存已读位置。');}
  }
  const highlights = day && view === 'today' ? <Highlights day={day}/> : null;
  return <Layout title="自动化动态" description="查看今日知识变化、待处理任务、下次计划与运行历史。">
    <main className={styles.page}>
      <div className={styles.title}><h1>自动化动态</h1>
        {['today', 'knowledge', 'errors'].includes(view) && <button onClick={markRead} disabled={view !== 'knowledge' && !feed}>标为已读</button>}
      </div>
      {message && <small role="status">{message}</small>}
      <nav className={styles.tabs} aria-label="动态视图">
        {views.map(([id, name]) => <Link key={id} to={id === 'today' ? '/updates/' : '/updates/?view=' + id}
          aria-current={view === id ? 'page' : undefined}>{name}</Link>)}
      </nav>
      {view === 'knowledge' ? <Knowledge query={query}/> : view === 'runs' ?
        <RunHistory key={query.get('task')} initial={query.get('task') || ''} articles={publications}/> : <>
          {failed && <p role="alert">任务快照暂时不可用。 <button onClick={retry}>重试</button></p>}
          {feed && day ? <ActivityDashboard feed={feed} view={view} day={day} publications={publications}>{highlights}</ActivityDashboard>
            : <>{!failed && <p role="status">正在读取任务动态…</p>}{highlights}</>}
        </>}
    </main>
  </Layout>;
}
