import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type TouchEvent} from 'react';
import {Drawer, Portal, Tabs} from '@chakra-ui/react';
import Link from '@docusaurus/Link';
import {useHistory, useLocation} from '@docusaurus/router';
import type {HomeRecord} from '../../plugins/homeRecordsPlugin';
import {daysInCalendarMonth, shiftCalendarMonth} from './diaryCalendar';
import DiaryLifeTime from './DiaryLifeTime';
import styles from './DiaryMobileCalendar.module.css';

type CalendarState = {diaryTrigger?: string; readingY?: number};

function CalendarChevron() {
  return (
    <svg className={styles.chevron} width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 4.25 6 7.75 9.5 4.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DiaryCalendarTrigger({children, header = false}: {children: ReactNode; header?: boolean}) {
  const history = useHistory();
  const id = header ? 'diary-date' : 'diary-picker';
  useEffect(() => {
    if (!header) return;
    const desktop = window.matchMedia('(min-width: 1280px)');
    const dismiss = () => {
      const {search, state} = history.location;
      if (desktop.matches && new URLSearchParams(search).get('calendar') === '1' && (state as CalendarState)?.diaryTrigger) {
        history.goBack();
      }
    };
    desktop.addEventListener('change', dismiss);
    return () => desktop.removeEventListener('change', dismiss);
  }, [header, history]);
  function show() {
    const {pathname, search, hash} = history.location;
    const params = new URLSearchParams(search);
    params.set('calendar', '1');
    history.push({pathname, hash, search: params.toString(), state: {diaryTrigger: id, readingY: window.scrollY}});
  }
  return <button id={id} type="button" className={header ? styles.date : styles.trigger}
    aria-haspopup="dialog" onClick={show}>{children}{header && <CalendarChevron />}</button>;
}

type Props = {date: string; today: string; records: HomeRecord[]; annualLink: (year: string) => string | undefined};

export default function DiaryMobileCalendar({date, today, records, annualLink}: Props) {
  const history = useHistory();
  const location = useLocation<CalendarState>();
  const open = new URLSearchParams(location.search).get('calendar') === '1';
  const sheet = useRef<HTMLDivElement>(null);
  const trigger = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!open) return;
    trigger.current = location.state?.diaryTrigger;
    const top = location.state?.readingY;
    if (top === undefined) return;
    queueMicrotask(() => window.scrollTo({top, behavior: 'instant'}));
  }, [open, location.state]);
  const readingMonth = date.slice(0, 7);
  const [month, setMonth] = useState(readingMonth);
  const [chooseMonth, setChooseMonth] = useState(false);
  const start = useRef<{x: number; y: number} | null>(null);
  const index = useMemo(() => new Map(records.filter(item => !today || item.date <= today)
    .map(item => [item.date, item.to])), [records, today]);
  const current = records.findIndex(item => item.date === date);
  const previous = current < 0 ? undefined : records[current + 1];
  const newer = records[current - 1];
  const next = newer && index.has(newer.date) ? newer : undefined;
  const first = Number((records.at(-1)?.date ?? date).slice(0, 4));
  const thisMonth = (today || date).slice(0, 7);
  const last = Number(thisMonth.slice(0, 4));
  const year = month.slice(0, 4);
  const yearLink = annualLink(year);
  const firstColumn = (new Date(month + '-01T00:00:00Z').getUTCDay() + 6) % 7 + 1;
  const days = Array.from({length: daysInCalendarMonth(month)}, (_, i) => month + '-' + String(i + 1).padStart(2, '0'));
  const count = days.filter(day => index.has(day)).length;
  const canBack = chooseMonth ? Number(year) > first : month > first + '-01';
  const canForward = chooseMonth ? Number(year) < last : month < thisMonth;

  function close() {
    if (location.state?.diaryTrigger) history.goBack();
    else {
      const params = new URLSearchParams(location.search);
      params.delete('calendar');
      history.replace({...location, search: params.toString()});
    }
  }
  function select(day: string) {
    const to = index.get(day);
    if (day === date) close();
    else if (to) {
      trigger.current = undefined;
      history.replace(to);
    }
  }
  function changeMonth(value: string) {
    setMonth(value);
    setChooseMonth(false);
  }
  function move(delta: number) {
    if (delta < 0 ? canBack : canForward) setMonth(shiftCalendarMonth(month, delta * (chooseMonth ? 12 : 1)));
  }
  function begin(event: TouchEvent) {
    const touch = event.touches[0];
    start.current = event.touches.length === 1 ? {x: touch.clientX, y: touch.clientY} : null;
  }
  function finish(event: TouchEvent, handle = false) {
    if (!start.current) return;
    const dx = event.changedTouches[0].clientX - start.current.x;
    const dy = event.changedTouches[0].clientY - start.current.y;
    start.current = null;
    if (handle && dy > 48 && dy > Math.abs(dx)) close();
    if (!handle && Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
  }

  return <>
    <nav className={styles.pager} aria-label="日记翻页">
      {previous ? <Link to={previous.to}>‹　上一篇</Link> : <span>‹　上一篇</span>}
      <DiaryCalendarTrigger>日历</DiaryCalendarTrigger>
      {next ? <Link to={next.to}>下一篇　›</Link> : <span>下一篇　›</span>}
    </nav>
    <Drawer.Root placement="bottom" preventScroll={false} lazyMount unmountOnExit open={open}
      onOpenChange={({open}) => { if (!open) close(); }}
      onExitComplete={() => changeMonth(readingMonth)}
      finalFocusEl={() => trigger.current ? document.getElementById(trigger.current) : null}
      initialFocusEl={() => sheet.current}>
      <Portal>
        <Drawer.Backdrop className={styles.backdrop} />
        <Drawer.Positioner className={styles.positioner}>
          <Drawer.Content ref={sheet} className={styles.sheet} aria-label="日记日历与人生时间">
            <Tabs.Root defaultValue="calendar" unstyled lazyMount>
              <div className={styles.handle} onTouchStart={begin} onTouchEnd={event => finish(event, true)}>
                <Tabs.List className={styles.tabs} aria-label="时间视图">
                  <Tabs.Trigger value="calendar">日历</Tabs.Trigger>
                  <Tabs.Trigger value="life">人生时间</Tabs.Trigger>
                </Tabs.List>
                <Drawer.CloseTrigger className={styles.close} aria-label="关闭日历">×</Drawer.CloseTrigger>
              </div>
              <Tabs.Content value="calendar" className={styles.panel}>
                <div className={styles.toolbar}>
                  <button type="button" disabled={!canBack} aria-label={chooseMonth ? '上一年' : '上个月'} onClick={() => move(-1)}>‹</button>
                  <button type="button" id="diary-month" aria-live="polite" aria-expanded={chooseMonth} onClick={() => setChooseMonth(!chooseMonth)}>
                    {year} 年{!chooseMonth && ' ' + Number(month.slice(5)) + ' 月'}<CalendarChevron />
                  </button>
                  <button type="button" disabled={!canForward} aria-label={chooseMonth ? '下一年' : '下个月'} onClick={() => move(1)}>›</button>
                </div>
                <div className={styles.body} onTouchStart={begin} onTouchEnd={event => finish(event)}>
                  {chooseMonth ? <div className={styles.months}>
                    {Array.from({length: 12}, (_, i) => {
                      const key = year + '-' + String(i + 1).padStart(2, '0');
                      return <button type="button" key={key} disabled={key > thisMonth}
                        aria-pressed={key === month} onClick={() => changeMonth(key)}><span>{i + 1} 月</span></button>;
                    })}
                  </div> : <>
                    <div className={styles.week} aria-hidden="true">{Array.from('一二三四五六日', day => <span key={day}>{day}</span>)}</div>
                    <div className={styles.days}>
                      {days.map((day, i) => <button type="button" key={day} style={i === 0 ? {gridColumnStart: firstColumn} : undefined}
                        disabled={!index.has(day)} aria-current={day === date ? 'date' : undefined} data-today={day === today || undefined}
                        aria-label={day + (day === date ? '，正在阅读' : '') + (day === today ? '，今天' : '') + (index.has(day) ? '' : '，暂无日记')}
                        onClick={() => select(day)}><span>{i + 1}</span></button>)}
                    </div>
                  </>}
                </div>
                <footer className={styles.footer}>
                  <button type="button" onClick={() => changeMonth(readingMonth)}>本篇所在月</button>
                  {chooseMonth && yearLink ? <Link to={yearLink} replace>全年回顾 →</Link> :
                    <span aria-live="polite">{chooseMonth ? '选择月份' : count ? count + ' 篇日记' : '本月暂无日记'}</span>}
                  <button type="button" onClick={() => index.has(today) ? select(today) : changeMonth(thisMonth)}>今天</button>
                </footer>
              </Tabs.Content>
              <Tabs.Content value="life" className={styles.panel}>
                {today && <DiaryLifeTime today={today} readingDate={date} compact />}
              </Tabs.Content>
            </Tabs.Root>
          </Drawer.Content>
        </Drawer.Positioner>
      </Portal>
    </Drawer.Root>
  </>;
}
