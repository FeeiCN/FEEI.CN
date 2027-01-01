type Entry = {key?: string; pathname: string; search: string; hash: string};
type Route = {previousLocation: Entry | null; location: Entry};
type Position = {top: number; left: number; right: number; expanded: Set<string>; details: number[]};
const visits = new Map<string, Position>();
const key = (entry: Entry) => entry.key ?? entry.pathname + entry.search + entry.hash;
const leftPane = () => document.querySelector<HTMLElement>('.theme-doc-sidebar-container nav');
const rightPane = () => document.querySelector<HTMLElement>('[data-doc-toc-scroll]');

export function readingPosition(location: Entry) {
  return visits.get(key(location));
}

export function onRouteUpdate({previousLocation, location}: Route) {
  if (!previousLocation || previousLocation.pathname === location.pathname) return;
  const root = document.querySelector('.theme-doc-markdown');
  if (!root) return;
  const left = leftPane();
  const expanded = new Set(Array.from(left?.querySelectorAll<HTMLElement>(
    'li[data-reading-category]:not(.menu__list-item--collapsed)') ?? [], item => item.dataset.readingCategory!));
  const details = Array.from(root.querySelectorAll('details')).flatMap((item, i) => item.open ? [i] : []);
  visits.set(key(previousLocation), {top: window.scrollY, left: left?.scrollTop ?? 0,
    right: rightPane()?.scrollTop ?? 0, expanded, details});
  if (visits.size > 24) visits.delete(visits.keys().next().value!);
}

export function onRouteDidUpdate({location, previousLocation}: Route) {
  if (!previousLocation || previousLocation.pathname === location.pathname) return;
  const saved = readingPosition(location);
  if (!saved) return;
  const root = document.querySelector('.theme-doc-markdown');
  if (!root) return;
  root.querySelectorAll('details').forEach((el, i) => { el.open = saved.details.includes(i); });
  const restore = () => {
    if (!root.isConnected) return;
    window.scrollTo({top: saved.top, behavior: 'instant'});
    leftPane()?.scrollTo({top: saved.left, behavior: 'instant'});
    rightPane()?.scrollTo({top: saved.right, behavior: 'instant'});
  };
  restore();
  requestAnimationFrame(restore);
}
