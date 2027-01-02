import {useEffect, useState} from 'react';

export type Run = {
  key: string; id?: string; task?: string; at: string; updated: string; status: string;
  parts?: Record<string, string>; stage?: string; trigger: string; attempts: number; auto?: boolean; deploy?: string;
};
export type Feed = {
  plans?: Plan[]; generated: string; workflows: Record<string, string>; rows: Run[];
  tasks: string[]; private: string[]; shared: string[]; missing: string[];
};
export const articleKey = 'feei.updates.seen';
export const runKey = 'feei.activity.seen';
export const errors = new Set(['失败', '超时', '启动失败', '等待处理', '已过期', '受阻']);
export const readEvent = 'feei:read';
export function mark(key: string, value: string) {
  localStorage.setItem(key, value);
  window.dispatchEvent(new Event(readEvent));
}
export function useMarker(key: string) {
  const [value, set] = useState('');
  useEffect(() => {
    function read() {
      try {set(localStorage.getItem(key) || '');} catch {set('');}
    }
    read();
    window.addEventListener(readEvent, read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener(readEvent, read);
      window.removeEventListener('storage', read);
    };
  }, [key]);
  return value;
}

let cached: Feed | undefined;
let pending: Promise<Feed> | undefined;
function fetchFeed() {
  if (!pending) {
    pending = fetch('/data/automation/activity.json', {cache: 'no-cache'})
      .then(async response => {
        if (!response.ok) throw new Error('状态快照不可用');
        const data = await response.json();
        if (!Array.isArray(data.rows) || !data.workflows || !Date.parse(data.generated)) throw new Error('快照格式异常');
        cached = data;
        return data;
      }).finally(() => {pending = undefined;});
  }
  return pending;
}
let lastFetch = 0;
export function useActivity(enabled: boolean) {
  const [feed, setFeed] = useState<Feed>();
  const [failed, setFailed] = useState(false);
  const [version, reload] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    function load() {
      if (cached && Date.now() - lastFetch < 300000) {
        setFeed(cached);
        return;
      }
      fetchFeed().then(data => {
        lastFetch = Date.now();
        if (live) {setFeed(data); setFailed(false);}
      }).catch(() => {if (live) setFailed(true);});
    }
    load();
    const timer = setInterval(() => {if (!document.hidden) load();}, 300000);
    return () => {live = false; clearInterval(timer);};
  }, [enabled, version]);
  return {feed, failed, retry: () => {lastFetch = 0; reload(v => v + 1);}};
}

export type Plan = {key: string; name: string; next?: string; lateBefore?: string};
export function beijing(iso: string) {
  return new Date(Date.parse(iso) + 28800000).toISOString().slice(0, 16).replace('T', ' ');
}
const good = (r: Run) => ['成功', '无更新'].includes(r.status);
const active = (r: Run) => ['运行中', '排队中', '等待中'].includes(r.status);
const ignored = (r: Run) => ['取消', '跳过', '中性'].includes(r.status);

export function taskList(feed: Feed) {
  const groups = new Map<string, {plan: Plan; runs: Run[]}>();
  function group(plan: Plan) {
    const id = plan.key + '/' + plan.name;
    if (!groups.has(id)) groups.set(id, {plan, runs: []});
    return groups.get(id)!;
  }
  for (const plan of feed.plans || []) group(plan);
  for (const row of feed.rows) {
    const names = row.task?.split('、') || [feed.workflows[row.key]];
    for (const name of names) {
      group({key: row.key, name}).runs.push({...row, status: row.parts?.[name] || row.status});
    }
    if (row.deploy && row.deploy !== '跳过') {
      group({key: 'deploy', name: feed.workflows.deploy}).runs.push({...row, key: 'deploy', status: row.deploy});
    }
  }
  return [...groups.values()].map(({plan, runs}) => {
    const latest = runs[0];
    const effective = runs.filter(r => !ignored(r));
    const last = effective[0];
    const completed = effective.filter(r => !active(r));
    const lastFailure = completed.find(r => errors.has(r.status));
    const failures = completed.findIndex(r => !errors.has(r.status));
    const streak = failures < 0 ? completed.length : failures;
    const retry = last && active(last) && (last.attempts > 1 || streak > 0);
    const open = !!last && errors.has(last.status) && !(last.key === 'check' && last.deploy && errors.has(last.deploy));
    const recovered = completed.find((r, i) => good(r) &&
      (r.attempts > 1 || (completed[i + 1] && errors.has(completed[i + 1].status))));
    const late = !!(latest && plan.lateBefore && Date.parse(latest.at) < Date.parse(plan.lateBefore));
    const quiet = completed.length >= 3 && completed.slice(0, 3).every(r => r.status === '无更新');
    return {plan, runs, latest, lastFailure, streak, retry, open, recovered, late, quiet};
  });
}
export type Task = ReturnType<typeof taskList>[number];
export function pendingTasks(feed: Feed) {
  return taskList(feed).filter(t => t.open);
}
export function readCount(recent: [string, boolean][], seen: string) {
  if (!seen) return 0;
  const end = recent.findIndex(([sha]) => sha === seen.slice(0, 12));
  return recent.slice(0, end < 0 ? recent.length : end).filter(([, important]) => important).length;
}
