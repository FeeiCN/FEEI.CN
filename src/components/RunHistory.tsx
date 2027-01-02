import React, {useState} from 'react';
import Link from '@docusaurus/Link';
import type {Update} from '../../plugins/updates';
import {errors, exception, mark, runKey, useActivity, useMarker, type Run} from '../utils/activity';
import styles from '../pages/updates.module.css';

const actions = 'https://github.com/FeeiCN/FEEI.CN/actions';
function local(date: string) {
  return new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
}
function statusLine(row: Run, newer?: Run) {
  if (row.status === '取消') return '运行已取消，未确认交付。';
  if (errors.has(row.status)) {
    const reason = row.stage ? row.stage + '阶段' + row.status : row.status;
    if (newer && ['成功', '无更新'].includes(newer.status)) return reason + '，同一任务后续已正常运行。';
    if (newer && errors.has(newer.status)) return reason + '，请查看最近一次异常。';
    return reason + '。建议检查' + (row.stage || '任务状态') + '，确认是否需要处理。';
  }
  if (row.attempts > 1 && ['成功', '无更新'].includes(row.status)) return '重跑已通过，无需处理。';
  return '';
}

export default function RunHistory({issues, articles}: {issues: boolean; articles: Pick<Update, 'run' | 'title' | 'to' | 'diff'>[]}) {
  const {feed, failed, retry} = useActivity(true);
  const since = useMarker(runKey);
  const [key, setKey] = useState('');
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('');
  const [unread, setUnread] = useState(false);
  const [limit, setLimit] = useState(24);
  const [cannotSave, setCannotSave] = useState(false);
  if (!feed) return <p role="status">{failed ? <>暂时无法获取任务状态。 <button onClick={retry}>重试</button> · <a href={actions}>GitHub Actions</a></> : '正在读取任务动态…'}</p>;
  const {rows, workflows, shared, missing} = feed;
  const latest = new Map<string, Run>();
  const identity = (r: Run) => r.key + '/' + (r.task || '');
  const tasks = new Set<string>(feed.tasks);
  const results = new Map<string, typeof articles>();
  for (const article of articles) {
    if (!article.run) continue;
    if (!results.has(article.run)) results.set(article.run, []);
    results.get(article.run)!.push(article);
  }
  for (const r of rows) {
    if (!latest.has(identity(r))) latest.set(identity(r), r);
    if (r.task) r.task.split('、').forEach(t => tasks.add(t));
  }
  const isNew = (r: Run) => !!since && r.updated > since;
  const match = (r: Run) => !key || r.key === key || r.task?.split('、').includes(key) || (key === 'deploy' && !!r.deploy && r.deploy !== '跳过');
  const filtered = rows.filter(r => match(r) && (!issues || exception(r)) &&
    (!date || local(r.at).startsWith(date)) && (!status || status === r.status) && (!unread || isNew(r)));
  const newest = rows.reduce((last, r) => r.updated > last ? r.updated : last, '');
  function readAll() {
    try {mark(runKey, newest); setUnread(false);} catch {setCannotSave(true);}
  }
  function reset() {
    setKey(''); setDate(''); setStatus(''); setUnread(false); setLimit(24);
  }
  return <>
    <p>快照时间 {local(feed.generated)}（北京时间） · 计划每 30 分钟同步</p>
    {(failed || Date.now() - Date.parse(feed.generated) > 7200000) &&
      <p role="alert">当前为上次快照，最新状态请查看 <a href={actions}>GitHub Actions</a>。 <button onClick={retry}>重新读取</button></p>}
    {!!missing.length && <p role="alert">部分记录不完整：{missing.map(k => workflows[k]).join('、')}</p>}
    <div className={styles.filters}>
      <label className={styles.wide}>工作流或任务<select value={key} onChange={e => {setKey(e.target.value); setLimit(24);}}>
        <option value="">全部任务</option>
        <optgroup label="任务方向">{[...tasks].map(t => <option key={t}>{t}</option>)}</optgroup>
        <optgroup label="工作流">{Object.entries(workflows).filter(([k]) => !shared.includes(k)).map(([k, name]) =>
          <option key={k} value={k}>{name}</option>)}</optgroup>
      </select></label>
      <label>运行结果<select value={status} onChange={e => setStatus(e.target.value)}><option value="">全部结果</option>
        {[...new Set(rows.map(r => r.status))].map(s => <option key={s}>{s}</option>)}</select></label>
      <label>开始日期<input type="date" value={date} onChange={e => setDate(e.target.value)}/></label>
    </div>
    <div className={styles.bar}>
      <span role="status">共 {filtered.length} 次</span>
      {(date || key || status || unread) && <button onClick={reset}>清除筛选</button>}
      {since && <label><input type="checkbox" checked={unread} onChange={e => setUnread(e.target.checked)}/> 只看未读（{rows.filter(isNew).length}）</label>}
      <button onClick={readAll} disabled={!newest || newest === since}>全部任务标为已读</button>
    </div>
    {cannotSave && <p>浏览器不允许保存已读位置。</p>}
    <details className={styles.scope}>
      <summary>收录范围与状态说明</summary>
      <p>每个独立工作流显示最近 12 次运行，安全研究和长期目标各 30 次。{shared.map(s => workflows[s]).join('、')}随发起任务展示，网站部署也可单独筛选。同步任务自身在下一轮显示。</p>
      <p>成功表示运行通过。无更新、受阻以任务回执为准。仅展示已关联的公开文章，私有任务只显示状态。异常包含失败、取消及重跑记录，处理建议根据最近运行推断。</p>
      <Link to="/automation-tasks/">任务与调度说明</Link> · <a href={actions}>完整运行历史</a>
    </details>
    {!filtered.length && <p className={styles.empty}>当前快照中没有符合条件的{issues ? '异常' : '运行'}记录。</p>}
    {filtered.slice(0, limit).map((r, i) => {
      const last = latest.get(identity(r));
      const note = statusLine(r, last === r ? undefined : last);
      const links = r.id && results.get(r.id);
      return <article className={styles.entry} key={r.id || r.key + r.at + i}>
        <div className={styles.meta}>
          <time dateTime={r.at}>{local(r.at)}</time>
          <strong className={errors.has(r.status) ? styles.problem : ''}>{r.status}</strong>
          <span>{r.trigger || '事件触发'}</span>
          {isNew(r) && <b>未读</b>}
        </div>
        <h3>{r.task || workflows[r.key]}</h3>
        <div className={styles.meta}>
          {r.task && <span>{workflows[r.key]}</span>}
          {feed.private.includes(r.key) && <span>私有任务</span>}
          {r.deploy && <span>网站部署 · {r.deploy}</span>}
          <span>{r.attempts === 1 ? '未重跑' : (r.auto ? '最近一次为自动重跑 · ' : '') + '重跑 ' + (r.attempts - 1) + ' 次'}</span>
          <span>更新于 {local(r.updated)}</span>
        </div>
        {note && <p>{note}</p>}
        <div className={styles.links}>
          {links && links.map(article => article.to && <Link key={article.diff} to={article.to}>{article.title}</Link>)}
          {r.id && <a href={actions + '/runs/' + r.id}>运行详情</a>}
        </div>
      </article>;
    })}
    {filtered.length > limit && <button className={styles.more} onClick={() => setLimit(limit + 24)}>加载更多</button>}
  </>;
}
