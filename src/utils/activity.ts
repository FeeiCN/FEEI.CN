import {useEffect, useState} from 'react';

export type Run = {
  key: string; id?: string; task?: string; at: string; updated: string; status: string;
  stage?: string; trigger: string; attempts: number; auto?: boolean; deploy?: string;
};
export type Feed = {
  generated: string; workflows: Record<string, string>; rows: Run[];
  tasks: string[]; private: string[]; shared: string[]; missing: string[];
};
export const articleKey = 'feei.updates.seen';
export const runKey = 'feei.activity.seen';
export const errors = new Set(['失败', '超时', '启动失败', '等待处理', '已过期', '受阻']);
export const exception = (run: Run) => errors.has(run.status) || run.status === '取消' || run.attempts > 1;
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
