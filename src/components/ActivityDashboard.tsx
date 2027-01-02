import RunChart from './RunChart';
import React from 'react';
import TaskPanorama from './TaskPanorama';
import Link from '@docusaurus/Link';
import {beijing, taskList, type Task, type Feed, type Run} from '../utils/activity';
import type {Update} from '../../plugins/updates';
import styles from '../pages/updates.module.css';

type Publication = Pick<Update, 'run' | 'title' | 'to' | 'diff'>;
const url = 'https://github.com/FeeiCN/FEEI.CN/actions/runs/';
const history = (task: Task) => '/updates/?view=runs&task=' + encodeURIComponent(task.plan.name);
function Result({run}: {run: Run}) {
  return run.id ? <a href={url + run.id}>运行详情</a> : <span>私有任务</span>;
}
function advice(task: Task) {
  const stage = task.lastFailure?.stage;
  if (task.lastFailure?.status === '等待处理') return '检查运行详情中的待确认事项。';
  if (task.streak >= 2) return '已连续失败 ' + task.streak + ' 次，请检查最近一次失败。' +
    (task.plan.next ? '下次计划 ' + beijing(task.plan.next) + '。' : '');
  if (stage === '服务器部署') return '核对线上版本，再决定是否需要重新部署。';
  if (task.plan.next) return '下次计划 ' + beijing(task.plan.next) + '，可先等下一轮结果。';
  return '查看最近一次运行，确认任务是否需要重新执行。';
}
function Attention({tasks}: {tasks: Task[]}) {
  return <>{tasks.map(t => {
    const run = t.lastFailure!;
    return <article className={styles.alert} key={t.plan.key + t.plan.name}>
      <div className={styles.meta}><strong className={styles.problem}>{run.stage || t.plan.name} · {run.status}</strong>
        {run.stage && <span>{t.plan.name}</span>}<time>{beijing(run.at)}</time></div>
      <p>{advice(t)}</p>
      <div className={styles.links}><Link to={history(t)}>查看历史</Link>{run.id && <Result run={run}/>}</div>
    </article>;
  })}</>;
}

function Recovery({tasks}: {tasks: Task[]}) {
  return <>{tasks.map(t => {
    const r = t.recovered!;
    return <div className={styles.compact} key={t.plan.key + t.plan.name}>
      <Link to={history(t)}>{t.plan.name}</Link>
      <span>{r.attempts > 1 && r.auto ? '自动重跑通过' : r.trigger === '定时' ? '定时运行恢复' : '后续运行通过'} · {beijing(r.updated)}</span>
    </div>;
  })}</>;
}

export default function ActivityDashboard({feed, view, day, publications, children}: {
  feed: Feed; view: string; day: string; publications: Publication[]; children: React.ReactNode;
}) {
  const tasks = taskList(feed);
  const open = tasks.filter(t => t.open).sort((a, b) => b.streak - a.streak);
  const retrying = tasks.filter(t => t.retry);
  const restored = tasks.filter(t => !t.open && !t.retry && t.recovered);
  const recoveredToday = restored.filter(t => beijing(t.recovered!.updated).startsWith(day));
  const other = feed.rows.filter(r => ['取消', '跳过'].includes(r.status));
  const attention = <>
    <Attention tasks={open}/>
    {retrying.map(t => <p className={styles.hint} key={t.plan.key + t.plan.name}>
      <Link to={history(t)}>{t.plan.name}</Link> · {t.latest?.auto ? '自动重试中' : '正在重新运行'}，等待结果。
    </p>)}
  </>;
  return <>
    <div className={styles.stamp}>北京时间 · {beijing(feed.generated)} 同步 · 约每 30 分钟更新</div>
    {Date.now() - Date.parse(feed.generated) > 7200000 && <p role="alert">快照已超过两小时，状态可能有变化。<a href="https://github.com/FeeiCN/FEEI.CN/actions">核对最新运行</a></p>}
    {!!feed.missing.length && <p role="alert">部分状态缺失：{feed.missing.map(k => feed.workflows[k]).join('、')}</p>}
    {view === 'tasks' ? <TaskPanorama tasks={tasks} publications={publications}/> : view === 'errors' ? <>
      <h2>待关注 · {open.length} 项</h2>
      {attention}
      {!open.length && !retrying.length && <p>当前快照中没有未解决的失败。</p>}
      <details className={styles.fold}><summary>已恢复 · {restored.length} 项</summary><Recovery tasks={restored}/></details>
      <details className={styles.fold}><summary>取消或跳过 · {other.length} 次</summary>
        {other.map((r, i) => <div key={i} className={styles.compact}><span>{r.task || feed.workflows[r.key]}</span>
          <span>{beijing(r.at)} · {r.status}</span><Result run={r}/></div>)}
      </details>
      <p className={styles.hint}>同一任务按最近有效结果归并。后续成功或明确无更新才视为恢复，取消和跳过不代表问题解决。私有任务仅显示脱敏状态。</p>
    </> : <>
      <div className={styles.summary}>
        <Link to="/updates/?view=errors">待关注 <strong className={open.length ? styles.problem : ''}>{open.length}</strong></Link>
        <Link to="/updates/?view=errors">今日恢复 <strong>{recoveredToday.length}</strong></Link>
        <Link to="/updates/?view=runs">运行历史 →</Link>
      </div>
      {attention}
      <RunChart feed={feed} tasks={tasks} day={day}/>
      {children}
      {!!recoveredToday.length && <><h2>今日恢复</h2><Recovery tasks={recoveredToday}/></>}
      <p className={styles.hint}><Link to="/automation-tasks/">查看调度说明</Link></p>
    </>}
  </>;
}
