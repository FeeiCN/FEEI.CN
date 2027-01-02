import React, {useState} from 'react';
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

function Panorama({tasks, publications}: {tasks: Task[]; publications: Publication[]}) {
  const [query, setQuery] = useState('');
  const [watch, setWatch] = useState(false);
  const visible = tasks.filter(t => t.plan.name.toLowerCase().includes(query.trim().toLowerCase())
    && (!watch || t.open || t.late || t.quiet || t.retry));
  return <>
    <div className={styles.bar}>
      <input type="search" aria-label="查找任务" placeholder="查找任务" value={query} onChange={e => setQuery(e.target.value)}/>
      <label><input type="checkbox" checked={watch} onChange={e => setWatch(e.target.checked)}/> 只看需关注</label>
      <span role="status">{visible.length} 项</span>
    </div>
    <p className={styles.hint}>下次计划按工作流配置推算，实际运行受开关和排队影响。超过两个计划时段未运行、连续三次无更新会标出。</p>
    <div className={styles.table}>
      <div className={styles.head}><span>任务</span><span>最近运行</span><span>最近成果</span><span>下次计划</span><span>状态</span></div>
      {visible.map(t => {
        const r = t.latest;
        const article = publications.find(a => a.run && t.runs.some(item => item.id === a.run));
        const state = t.open ? t.streak > 1 ? '连续失败 ' + t.streak + ' 次' : t.lastFailure!.status
          : t.retry ? '重试中' : t.late ? '久未运行' : t.quiet ? '连续无更新' : r?.status || '暂无记录';
        return <div className={styles.task} key={t.plan.key + t.plan.name}>
          <Link to={history(t)}>{t.plan.name}</Link>
          <span data-label="最近运行">{r ? beijing(r.at).slice(5) : '—'}</span>
          <span data-label="最近成果">{article?.to ? <Link to={article.to}>{article.title}</Link>
            : r?.id ? <Result run={r}/> : r ? '私有记录' : '—'}</span>
          <span data-label="下次计划">{t.plan.next ? beijing(t.plan.next).slice(5) : '按需触发'}</span>
          <b className={t.open ? styles.problem : ''}>{state}</b>
        </div>;
      })}
    </div>
  </>;
}

export default function ActivityDashboard({feed, view, day, publications, children}: {
  feed: Feed; view: string; day: string; publications: Publication[]; children: React.ReactNode;
}) {
  const tasks = taskList(feed);
  const open = tasks.filter(t => t.open).sort((a, b) => b.streak - a.streak);
  const retrying = tasks.filter(t => t.retry);
  const restored = tasks.filter(t => !t.open && !t.retry && t.recovered);
  const today = feed.rows.filter(r => beijing(r.at).startsWith(day));
  const finished = today.filter(r => ['成功', '无更新', '失败', '超时', '启动失败', '受阻'].includes(r.status));
  const passed = finished.filter(r => ['成功', '无更新'].includes(r.status)).length;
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
    {view === 'tasks' ? <Panorama tasks={tasks} publications={publications}/> : view === 'errors' ? <>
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
      <div className={styles.stats}>
        <Link to="/updates/?view=errors"><strong className={open.length ? styles.problem : ''}>{open.length}</strong>待关注</Link>
        <Link to="/updates/?view=runs"><strong>{today.length}</strong>今日运行</Link>
        <Link to="/updates/?view=runs"><strong>{finished.length ? Math.round(passed * 100 / finished.length) + '%' : '—'}</strong>成功率</Link>
        <Link to="/updates/?view=errors"><strong>{recoveredToday.length}</strong>今日恢复</Link>
      </div>
      {attention}
      {children}
      {!!recoveredToday.length && <><h2>今日恢复</h2><Recovery tasks={recoveredToday}/></>}
      <p className={styles.hint}>仅统计当前快照中的今日运行。成功率按已得出结果的运行计算，无更新计入成功，取消、跳过和进行中不计入。<Link to="/automation-tasks/">查看调度说明</Link></p>
    </>}
  </>;
}
