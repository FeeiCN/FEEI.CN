import React, {useEffect, useState} from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import {useHistory, useLocation} from '@docusaurus/router';
import RunHistory from '../components/RunHistory';
import {articleKey, mark, useMarker} from '../utils/activity';
import type {Update} from '../../plugins/updates';
import styles from './updates.module.css';

const {rows, total, domains, tasks, publications} = require('@generated/home-records-plugin/default/updates.json') as {
  rows: Update[]; total: number; domains: string[]; tasks: string[]; publications: Pick<Update, 'run' | 'title' | 'to' | 'diff'>[];
};
const repo = 'https://github.com/FeeiCN/FEEI.CN';

const defaults = {domain: '', task: '', kind: '', date: '', unread: false};
const filters = [
  ['domain', '领域', domains], ['task', '任务', ['自动研究', ...tasks]],
  ['kind', '类型', ['新增', '修改', '纠错', '删除']],
] as const;

function Entry({row, unread}: {row: Update; unread: boolean}) {
  const commit = repo + '/commit/' + row.sha;
  return <article className={styles.entry}>
    <div className={styles.meta}>
      <time dateTime={row.date + '+08:00'}>{row.date.slice(11)}</time>
      <strong>{row.kind}</strong><span>{row.domain}</span><span>{row.task}</span>
      {unread && <b>未读</b>}
    </div>
    <h3>{row.to ? <Link to={row.to}>{row.title}</Link> : row.title}</h3>
    {row.excerpt && <p>{row.excerpt}</p>}
    {row.subject !== '更新' + row.task && row.subject !== row.title && <p>{row.subject}</p>}
    <div className={styles.links}>
      <a href={commit + '#diff-' + row.diff}>查看差异（+{row.added} / −{row.removed} 行）</a>
      <a href={commit}>提交 {row.sha.slice(0, 7)}</a>
      {row.run && <a href={repo + '/actions/runs/' + row.run}>任务记录</a>}
    </div>
    {!!row.sources?.length && <details>
      <summary>新增参考资料（{row.sources.length}）</summary>
      <ul>{row.sources.map(([url, name]) => <li key={url}><a href={url}>{name}</a></li>)}</ul>
    </details>}
  </article>;
}

export default function Updates() {
  const [all, setAll] = useState(rows);
  const history = useHistory();
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const filter = {
    domain: query.get('domain') || '', kind: query.get('kind') || '', date: query.get('date') || '',
    task: query.get('task') === 'auto' ? '自动研究' : query.get('task') || '',
    unread: query.get('unread') === '1',
  };
  const [limit, setLimit] = useState(24);
  const seen = useMarker(articleKey);
  const [failed, setFailed] = useState(false);
  const [memoryOnly, setMemoryOnly] = useState(false);
  const view = query.get('view');
  const activity = view === 'runs' || view === 'errors';
  const active = Object.values(filter).some(Boolean);
  const boundary = seen ? all.findIndex(row => row.sha === seen) : 0;
  const loading = !activity && all.length < total && (active || limit > all.length || boundary < 0);
  useEffect(() => {
    if (!loading || failed) return;
    import('../utils/updatesArchive').then(module => setAll(rows.concat(module.default))).catch(() => setFailed(true));
  }, [loading, failed]);
  const unreadCount = boundary < 0 ? all.length : boundary;
  const matches = all.filter((row, index) =>
    (!filter.unread || index < unreadCount) && (!filter.date || row.date.startsWith(filter.date)) &&
    (!filter.domain || row.domain === filter.domain) && (!filter.kind || row.kind === filter.kind) &&
    (!filter.task || (filter.task === '自动研究' ? !!row.run : row.task === filter.task)));
  const count = active ? matches.length : total;
  function change(patch: Partial<typeof defaults>) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({...filter, ...patch})) {
      if (value) params.set(key, value === true ? '1' : value === '自动研究' ? 'auto' : value);
    }
    history.replace({pathname: location.pathname, search: params.toString()});
    setLimit(24);
  }
  function markRead() {
    try {mark(articleKey, rows[0].sha);} catch {setMemoryOnly(true);}
    change({unread: false});
  }
  return <Layout title="自动化动态" description="查看站内文章变化、自动任务结果和异常处理记录。">
    <main className={styles.page}>
      <h1>自动化动态</h1>
      <nav className={styles.tabs} aria-label="动态视图">
        <Link to="/updates/" aria-current={!activity ? 'page' : undefined}>内容更新</Link>
        <Link to="/updates/?view=runs" aria-current={view === 'runs' ? 'page' : undefined}>任务动态</Link>
        <Link to="/updates/?view=errors" aria-current={view === 'errors' ? 'page' : undefined}>异常记录</Link>
      </nav>
      {activity ? <RunHistory key={view} issues={view === 'errors'} articles={publications}/> : <>
      <p>按北京时间排列。选择「自动研究」可只看自动入库的文章。</p>
      <div className={styles.filters}>
        {filters.map(([key, label, values]) => <label key={key}>{label}
          <select value={filter[key]} onChange={e => change({[key]: e.target.value})}>
            <option value="">全部{label}</option>
            {values.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>)}
        <label>日期<input type="date" value={filter.date} onChange={e => change({date: e.target.value})}/></label>
      </div>
      <div className={styles.bar}>
        <span role="status">{loading ? failed ? '历史记录加载失败' : '正在加载…' : '共 ' + count + ' 条'}</span>
        {loading && failed && <button onClick={() => setFailed(false)}>重试</button>}
        {active && <button onClick={() => change(defaults)}>清除筛选</button>}
        {(seen || filter.unread) && <label><input type="checkbox" checked={filter.unread} onChange={e => change({unread: e.target.checked})}/> 只看未读（{unreadCount}）</label>}
        <button disabled={!rows.length || seen === rows[0]?.sha} onClick={markRead}>全部内容标为已读</button>
      </div>
      <small>{memoryOnly ? '浏览器不允许保存已读位置。' : '已读位置只保存在当前浏览器。标记后，下次可只看新变化。'}</small>
      {!loading && !count && <p className={styles.empty}>没有符合条件的更新。</p>}
      {matches.slice(0, limit).map((row, i) => <React.Fragment key={row.sha + row.diff}>
        {row.date.slice(0, 10) !== matches[i - 1]?.date.slice(0, 10) && <h2>{row.date.slice(0, 10)}</h2>}
        <Entry row={row} unread={all.indexOf(row) < unreadCount}/>
      </React.Fragment>)}
      {!loading && count > limit && <button className={styles.more} onClick={() => setLimit(limit + 24)}>加载更多</button>}
      </>}
    </main>
  </Layout>;
}
