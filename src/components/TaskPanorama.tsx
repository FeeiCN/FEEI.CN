import React, {useState} from 'react';
import Link from '@docusaurus/Link';
import {beijing, type Task} from '../utils/activity';
import {category, recentTrend, states} from '../utils/runChart';
import type {Update} from '../../plugins/updates';
import styles from './TaskPanorama.module.css';

type Publication = Pick<Update, 'run' | 'title' | 'to' | 'diff'>;
const filters = ['全部', '需关注', '进行中', '已通过', '其他'];
function status(task: Task) {
  const {latest, open, streak, retry, quiet, late, lastFailure} = task;
  if (!latest) return {group: 4, text: '暂无记录'};
  if (open) return {group: 1, text: streak > 1 ? '连续失败 ' + streak + ' 次' : lastFailure!.status};
  if (retry || category(latest.status) === 2) return {group: 2, text: retry ? '重试中' : latest.status};
  if (late || quiet) return {group: 1, text: late ? '久未运行' : '连续无更新'};
  return {group: category(latest.status) === 0 ? 3 : 4, text: latest.status};
}
function TaskRow({task, publications}: {task: Task; publications: Publication[]}) {
  const {plan, latest, runs} = task;
  const {slots, passed, decided, latest: recent} = recentTrend(runs);
  const {text, group} = status(task);
  const article = publications.find(p => p.run && runs.some(r => r.id === p.run));
  const label = slots.flatMap(r => r ? [beijing(r.at) + ' ' + r.status] : []).join('，');
  const [expanded, setExpanded] = useState(false);
  return <div className={styles.task}>
    <button type="button" className={styles.toggle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span className={styles.identity}>
        <b>{plan.name}</b>
        <span className={styles.state} data-group={group}>{text}</span>
      </span>
      <span className={styles.trend}>
        <span className={styles.strip} role="img" aria-label={label || '暂无运行记录'}>
          {slots.map((r, i) => <i key={i} data-state={r && category(r.status)}
            title={r ? beijing(r.at) + ' · ' + r.status : '无记录'}/>)}
        </span>
        <span className={styles.ratio}>{decided ? passed + '/' + decided + ' 通过' : '—'}</span>
      </span>
      <span className={styles.times}>
        <span>最近 <time>{latest ? beijing(latest.at).slice(5) : '暂无记录'}</time></span>
        <span>下次 <time>{plan.next ? beijing(plan.next).slice(5) : '按需触发'}</time></span>
      </span>
      <span aria-hidden="true" className={styles.chevron}/>
    </button>
    {article?.to && !expanded && <div className={styles.result}>最近成果 <Link to={article.to}>{article.title}</Link></div>}
    {expanded && <div className={styles.detail}>
      <div className={styles.detailTitle}><b>最近 {recent.length} 次运行</b>
        <Link to={'/updates/?view=runs&task=' + encodeURIComponent(plan.name)}>全部历史 →</Link>
      </div>
      {!latest && <p>当前快照没有这项任务的运行记录。</p>}
      {recent.map((r, i) => <div className={styles.record} key={i}>
        <time dateTime={r.at}>{beijing(r.at).slice(5)}</time>
        <span><i data-state={category(r.status)}/>{r.status}</span>
        <span>{r.trigger}{r.attempts > 1 ? ' · 重跑 ' + (r.attempts - 1) + ' 次' : ''}</span>
        {r.id ? <a href={'https://github.com/FeeiCN/FEEI.CN/actions/runs/' + r.id}>详情</a> : <span>私有</span>}
        {r.id && publications.filter(p => p.run === r.id && p.to).map(p =>
          <Link key={p.diff} className={styles.paper} to={p.to!}>{p.title}</Link>)}
      </div>)}
    </div>}
  </div>;
}

export default function TaskPanorama({tasks, publications}: {tasks: Task[]; publications: Publication[]}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(0);
  const sorted = tasks.map(task => ({task, group: status(task).group})).sort((a, b) =>
    a.group - b.group || Number(b.task.open) - Number(a.task.open) ||
    (b.task.latest?.at || '').localeCompare(a.task.latest?.at || ''));
  const visible = sorted.filter(({task, group}) => (!filter || group === filter)
    && task.plan.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className={styles.pane} aria-label="任务运行趋势">
    <div className={styles.controls}>
      <div className={styles.filters}>{filters.map((name, i) =>
        <button type="button" key={name} aria-pressed={filter === i} onClick={() => setFilter(i)}>
          {name} <b>{sorted.filter(t => !i || i === t.group).length}</b>
        </button>)}</div>
      <input type="search" aria-label="查找任务" placeholder="查找任务" value={query} onChange={e => setQuery(e.target.value)}/>
    </div>
    <div className={styles.key}>
      <span>最近 10 次 · 左旧右新</span>
      {states.map((name, i) => <span key={name}><i data-state={i}/>{name}</span>)}
      <span><i/>无记录</span>
    </div>
    <div className={styles.head}><span>任务与状态</span><span>运行趋势</span><span>北京时间</span></div>
    {visible.map(({task}) => <TaskRow key={task.plan.key + task.plan.name} task={task} publications={publications}/>)}
    {!visible.length && <p role="status">没有匹配的任务。<button type="button" onClick={() => {setQuery(''); setFilter(0);}}>重置筛选</button></p>}
    <p className={styles.note}>点开任务查看逐次结果。通过含无更新，分母仅统计通过和异常。其他含取消与跳过。下次时间按配置推算，实际运行受开关和排队影响。</p>
  </section>;
}
