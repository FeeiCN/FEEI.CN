import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import {useLocation} from '@docusaurus/router';
import {ThemeClassNames, useThemeConfig} from '@docusaurus/theme-common';
import {useNavbarMobileSidebar} from '@docusaurus/theme-common/internal';
import Original from '@theme-original/Navbar/MobileSidebar/Layout';
import type {Props} from '@theme/Navbar/MobileSidebar/Layout';
import SidebarIcon from '@site/src/components/SidebarIcon';
import {sidebarLabel} from '@site/src/utils/sidebarLabel';
import Magnifier from '@site/src/theme/SearchBar/Magnifier';
import {clearRecentArticles, recentArticles} from '@site/src/utils/recentArticles';
import {loadVersion} from './loadVersion';
import {buildSection, menu, shortcutIndex, type Entry, type Item} from './model';
import styles from './styles.module.css';

type Frame = {item: Item; top?: number; selected?: Item};

type Version = Awaited<ReturnType<typeof loadVersion>>;
const visits = new Map<string, {stack: Frame[]; collapsed: string[]; showAll: boolean}>();

function MenuPath({stack, goTo}: {stack: Frame[]; goTo: (index: number) => void}) {
  const path = useRef<HTMLOListElement>(null);
  const [compact, setCompact] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const el = path.current!;
    const measure = () => {
      el.dataset.measuring = '';
      const overflows = el.scrollWidth > el.clientWidth;
      delete el.dataset.measuring;
      setCompact(overflows);
      if (!overflows) setExpanded(false);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  return (
    <ol ref={path} className={styles.path} aria-label="菜单路径" aria-live="polite"
      data-compact={compact && !expanded ? true : undefined}>
      {stack.map(({item}, index) => (
        <React.Fragment key={index}>
          {index === 1 && compact && stack.length > 2 && (
            <li data-toggle>
              <span aria-hidden>›</span>
              <button type="button" aria-label={expanded ? '收起菜单路径' : '展开完整菜单路径'}
                aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? '收起' : '…'}
              </button>
            </li>
          )}
          <li>
            {index > 0 && <span aria-hidden>›</span>}
            {index === stack.length - 1
              ? <strong aria-current="location">{item.label}</strong>
              : <button type="button" onClick={() => goTo(index)}>{item.label}</button>}
          </li>
        </React.Fragment>
      ))}
    </ol>
  );
}

function Navigation({version, pathname, close}: {version: Version; pathname: string; close: () => void}) {
  const {navbar} = useThemeConfig();
  const visit = useLocation().key ?? pathname;
  const saved = visits.get(visit);
  const [stack, setStack] = useState<Frame[]>(() => {
    if (saved) return saved.stack;
    const path = menu(version.version, navbar.items as Entry[], pathname, version.navigation);
    return path.map((item, i) => ({item, selected: path[i + 1]}));
  });
  const root = stack[0].item;
  const [recent, setRecent] = useState(() => recentArticles().filter(path => path !== pathname));
  const [links] = useState(() => shortcutIndex(root));
  const [otherLinks, setOtherLinks] = useState<Record<string, Item>>({});
  const latest = version.navigation?.latest || links.latest;
  const history = recent.flatMap(path => links.articles.get(path) ?? otherLinks[path] ?? []);
  const [pending, setPending] = useState<Item>();
  const [failed, setFailed] = useState<Item>();
  const request = useRef(0);
  const [showAllRecent, setShowAllRecent] = useState(saved?.showAll ?? false);
  const [collapsed, setCollapsed] = useState<string[]>(saved?.collapsed ?? []);
  const list = useRef<HTMLDivElement>(null);
  const touch = useRef<{x: number; y: number} | null>(null);
  const frame = stack[stack.length - 1];
  const parent = stack[stack.length - 2]?.item;
  useEffect(() => {
    if (parent || !version.recentLinks || !recent.some(path => !links.articles.has(path))) return;
    let active = true;
    version.recentLinks().then(data => { if (active) setOtherLinks(data.default); }).catch(() => {});
    return () => { active = false; };
  }, [parent, recent, links, version]);
  const back = () => parent ? setStack(stack.slice(0, -1)) : close();
  async function enter(item: Item) {
    const id = ++request.current;
    let next = item;
    setFailed(undefined);
    setPending(undefined);
    if (item.deferred) {
      const {entry, index} = item.deferred;
      setPending(item);
      try {
        if (!version.prepareSidebar || !entry.sidebarId) throw new Error('Missing sidebar loader');
        await version.prepareSidebar(entry.sidebarId);
        const group = buildSection(version.version, entry);
        const loaded = index == null ? group : group?.children?.[index];
        if (!loaded?.children) throw new Error('Missing sidebar section');
        next = loaded;
      } catch {
        if (id === request.current) setFailed(item);
        return;
      } finally {
        if (id === request.current) setPending(undefined);
      }
    }
    if (!list.current || id !== request.current) return;
    const top = list.current.scrollTop;
    setStack(current => current.at(-1) !== frame ? current :
      [...current.slice(0, -1), {...frame, top, selected: item}, {item: next}]);
  }
  useLayoutEffect(() => {
    const el = list.current!;
    const target = el.querySelector<HTMLElement>('[data-selected]') ??
      el.querySelector<HTMLElement>('[aria-current="page"]:not([data-recent] *)');
    el.scrollTop = frame.top ?? (target ? target.offsetTop - (el.clientHeight - target.offsetHeight) / 2 : 0);
    (target ?? el).focus({preventScroll: true});
  }, [frame]);

  useLayoutEffect(() => {
    const el = list.current!;
    const save = () => {
      visits.set(visit, {stack: [...stack.slice(0, -1), {...frame, top: el.scrollTop}], collapsed, showAll: showAllRecent});
      if (visits.size > 24) visits.delete(visits.keys().next().value!);
    };
    el.addEventListener('scroll', save, {passive: true});
    save();
    return () => el.removeEventListener('scroll', save);
  }, [stack, frame, collapsed, showAllRecent, visit]);

  function row(item: Item, index: number) {
    const period = item.incident && item.label.match(/^(\d{4}(?:[—–-]\d{4})?)(?:年|-)\s*(.+)$/);
    const {name, number} = sidebarLabel(period ? period[2] : item.label);
    const current = item.href?.replace(/\/$/, '') === pathname;
    const branch = item.children || item.deferred;
    const content = <>
      {item.incident ? <span className={styles.year}>{period && period[1].replace(/[—–-]/, '–\n')}</span> :
        item.date ? <time dateTime={item.date}>{item.date.slice(-2)}</time> :
        branch && <SidebarIcon icon={item.icon} disableHover />}
      <span className={styles.text} data-standard={number ? true : undefined}>
        <span>{name}</span>{number && <small>{number}</small>}
      </span>
      {item.badge && <small>{item.badge}</small>}
      {pending === item ? <small role="status">加载中…</small> : failed === item ?
        <small role="alert">加载失败，重试</small> : item.count != null && <small className={styles.count}>{item.count}</small>}
      {branch && <span className={styles.arrow} aria-hidden>›</span>}
    </>;
    return branch
      ? <button type="button" className={styles.row} key={index} data-selected={frame.selected === item || undefined}
          data-current={item.current} onClick={() => enter(item)}>{content}</button>
      : <Link className={styles.row} key={index} to={item.href!} onClick={close}
          data-incident={item.incident} aria-label={period ? item.label : undefined}
          aria-current={current ? 'page' : undefined}>{content}</Link>;
  }

  return (
    <nav className={styles.navigation} aria-label="站点导航"
      onTouchStart={event => {
        const point = event.touches[0];
        touch.current = event.touches.length === 1 ? {x: point.clientX, y: point.clientY} : null;
      }}
      onTouchCancel={() => {touch.current = null;}}
      onTouchEnd={event => {
        const start = touch.current;
        touch.current = null;
        const end = event.changedTouches[0];
        if (start && end.clientX - start.x > Math.max(64, Math.abs(end.clientY - start.y) * 1.6)) back();
      }}>
      {parent && <div className={styles.toolbar}>
        <button type="button" className={styles.back} onClick={back} aria-label={`返回${parent.label}`}>←</button>
        <MenuPath key={stack.length} stack={stack} goTo={index => setStack(stack.slice(0, index + 1))} />
      </div>}
      <div className={styles.list} ref={list} key={stack.length} tabIndex={-1}>
        {parent ? frame.item.children?.map(row) : <>
          <div className={styles.quick} role="group" aria-label="快捷访问">
            {latest && <Link to={latest} onClick={close}>最新日记</Link>}
            <Link to="/#featured" onClick={close}>精选阅读</Link>
            <Link to="/#annual" onClick={close}>年度总结</Link>
          </div>
          {!!history.length && <section className={styles.group} data-recent>
            <div className={styles.recent}>
              <strong>最近阅读</strong>
              {history.length > 2 && <button type="button" className="clean-btn" aria-expanded={showAllRecent}
                onClick={() => setShowAllRecent(!showAllRecent)}>{showAllRecent ? '收起' : `全部 ${history.length} 篇`}</button>}
              <button type="button" className="clean-btn" aria-label="清空最近阅读" onClick={() => {
                clearRecentArticles();
                setRecent([]);
                list.current?.focus({preventScroll: true});
              }}>清空</button>
            </div>
            {(showAllRecent ? history : history.slice(0, 2)).map(row)}
          </section>}
          {root.children?.map((item, index) => {
            if (!item.children) return row(item, index);
            const open = !collapsed.includes(item.label);
            return <section className={styles.group} key={item.label}>
              <button type="button" className={styles.row} aria-expanded={open} data-current={item.current}
                onClick={() => setCollapsed(open ? [...collapsed, item.label] : collapsed.filter(value => value !== item.label))}>
                <SidebarIcon icon={item.icon} disableHover />
                <strong className={styles.text}>{item.label}</strong>
                <small className={styles.count}>{item.count}</small>
                <span className={styles.arrow} aria-hidden>›</span>
              </button>
              {open && item.children.map(row)}
            </section>;
          })}
        </>}
      </div>
    </nav>
  );
}

export default function Layout(props: Props) {
  const {shown, toggle} = useNavbarMobileSidebar();
  const pathname = useLocation().pathname.replace(/\/$/, '');
  const [version, setVersion] = useState<Version>();
  const [failed, setFailed] = useState(false);
  const drawer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!shown || failed) return;
    const frame = requestAnimationFrame(() => {
      const panel = drawer.current;
      if (!panel || panel.contains(document.activeElement)) return;
      const target = panel.querySelector<HTMLElement>('[data-selected], [aria-current="page"], nav [tabindex="-1"], .navbar-sidebar__close');
      (target ?? panel).focus({preventScroll: true});
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, failed, version]);
  useEffect(() => {
    if (shown && !version && !failed) loadVersion().then(setVersion, () => setFailed(true));
  }, [shown, version, failed]);
  if (failed) return <Original {...props} />;
  return (
    <div className={`${ThemeClassNames.layout.navbar.mobileSidebar.container} navbar-sidebar ${styles.drawer}`}
      ref={drawer} tabIndex={-1} role="dialog" aria-modal="true" aria-label="导航" inert={!shown}
      onClick={event => {if ((event.target as Element).closest('.navbar-sidebar__brand a')) toggle();}}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not(:disabled)'))
          .filter(el => el.getClientRects().length);
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey ? event.target === first : event.target === last) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}>
      {props.header}
      <button type="button" className={`clean-btn ${styles.search}`} aria-label="搜索" onClick={() => {
        toggle();
        document.dispatchEvent(new Event('feei:open-search'));
      }}><Magnifier /></button>
      {shown && (version
        ? <Navigation key={pathname} version={version} pathname={pathname} close={toggle} />
        : <div className={styles.title} role="status">正在加载导航…</div>)}
    </div>
  );
}
