import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import {useLocation} from '@docusaurus/router';
import {ThemeClassNames, useThemeConfig} from '@docusaurus/theme-common';
import {useNavbarMobileSidebar} from '@docusaurus/theme-common/internal';
import Original from '@theme-original/Navbar/MobileSidebar/Layout';
import type {Props} from '@theme/Navbar/MobileSidebar/Layout';
import SidebarIcon from '@site/src/components/SidebarIcon';
import {sidebarLabel} from '@site/src/utils/sidebarLabel';
import {loadVersion, menu, type Entry, type Item} from './model';
import styles from './styles.module.css';

type Frame = {item: Item; top?: number; selected?: Item};

type Version = Awaited<ReturnType<typeof loadVersion>>;

function Navigation({version, pathname, close}: {version: Version; pathname: string; close: () => void}) {
  const {navbar} = useThemeConfig();
  const [stack, setStack] = useState<Frame[]>(() => {
    const path = menu(version, navbar.items as Entry[], pathname);
    return path.map((item, i) => ({item, selected: path[i + 1]}));
  });
  const list = useRef<HTMLDivElement>(null);
  const touch = useRef<{x: number; y: number} | null>(null);
  const frame = stack[stack.length - 1];
  const parent = stack[stack.length - 2]?.item;
  const back = () => parent ? setStack(stack.slice(0, -1)) : close();
  function enter(item: Item) {
    setStack([...stack.slice(0, -1), {...frame, top: list.current!.scrollTop, selected: item}, {item}]);
  }
  useLayoutEffect(() => {
    const el = list.current!;
    const target = el.querySelector<HTMLElement>('[aria-current="page"], [data-selected]');
    el.scrollTop = frame.top ?? (target ? target.offsetTop - (el.clientHeight - target.offsetHeight) / 2 : 0);
    (target ?? el).focus({preventScroll: true});
  }, [frame]);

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
        <button type="button" onClick={back}><span aria-hidden>←</span> <span>{parent.label}</span></button>
        {stack.length > 2 && <button type="button" onClick={() => setStack(stack.slice(0, 1))}>主菜单</button>}
      </div>}
      <div className={styles.title} aria-live="polite">{frame.item.label}</div>
      <div className={styles.list} ref={list} key={stack.length} tabIndex={-1}>
        {frame.item.children?.map((item, index) => {
          const {name, number} = sidebarLabel(item.label);
          const content = <>
            {item.date ? <time dateTime={item.date}>{item.date.slice(-2)}</time> :
              <SidebarIcon icon={item.icon} disableHover />}
            <span className={styles.text}><span>{name}</span>{number && <small>{number}</small>}</span>
            {item.badge && <small>{item.badge}</small>}
            {!!item.count && <small>{item.count}</small>}
            {item.children && <span className={styles.arrow} aria-hidden>›</span>}
          </>;
          return item.children
            ? <button type="button" className={styles.row} key={index} data-selected={frame.selected === item || undefined}
                onClick={() => enter(item)}>{content}</button>
            : <Link className={styles.row} key={index} to={item.href!} onClick={close}
                aria-current={item.href === pathname ? 'page' : undefined}>{content}</Link>;
        })}
      </div>
    </nav>
  );
}

export default function Layout(props: Props) {
  const {shown, toggle} = useNavbarMobileSidebar();
  const pathname = useLocation().pathname.replace(/\/$/, '');
  const [version, setVersion] = useState<Version>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (shown && !version && !failed) loadVersion().then(setVersion, () => setFailed(true));
  }, [shown, version, failed]);
  if (failed) return <Original {...props} />;
  return (
    <div className={`${ThemeClassNames.layout.navbar.mobileSidebar.container} navbar-sidebar ${styles.drawer}`}
      role="dialog" aria-modal="true" aria-label="导航" inert={!shown}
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
      {shown && (version
        ? <Navigation key={pathname} version={version} pathname={pathname} close={toggle} />
        : <div className={styles.title} role="status">正在加载导航…</div>)}
    </div>
  );
}
