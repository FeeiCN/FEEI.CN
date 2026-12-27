import {useEffect, useId, useMemo, useState} from 'react';
import {Popover, Portal, useMediaQuery} from '@chakra-ui/react';
import Link from '@docusaurus/Link';
import {usePluginData} from '@docusaurus/useGlobalData';
import type {HomeAnnualReview, HomeRecord} from '../../plugins/homeRecordsPlugin';
import AnnualDayPreview from './AnnualDayPreview';
import DiaryMobileCalendar from './DiaryMobileCalendar';
import DiaryLifeTime from './DiaryLifeTime';
import {intensityLevel, measureMedia} from './annualCalendarMetrics';
import {adjacentRecordedMonths, calendarDay, calendarYearPosition, daysInCalendarMonth, diaryCalendarId, shiftCalendarMonth, yearPosition} from './diaryCalendar';
import styles from './DailyRecordSidebar.module.css';

function Arrow({next = false}: {next?: boolean}) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"
    style={next ? {transform: 'rotate(180deg)'} : undefined}><path d="m14 6-6 6 6 6" /></svg>;
}

function useToday() {
  const [today, setToday] = useState('');
  useEffect(() => {
    const update = () => setToday(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date()));
    update();
    const timer = setInterval(update, 60000);
    return () => clearInterval(timer);
  }, []);
  return today;
}

export default function DailyRecordSidebar({date}: {date: string}) {
  const {dailyRecords, annualReviews, updatedAtByPermalink} = usePluginData('home-records-plugin') as {
    dailyRecords: HomeRecord[];
    annualReviews: HomeAnnualReview[];
    updatedAtByPermalink: Record<string, number>;
  };
  const [mobile] = useMediaQuery(['(max-width: 1279px)'], {fallback: [false]});
  const id = useId();
  const today = useToday();
  const [month, setMonth] = useState(date.slice(0, 7));
  const [touchMode, setTouchMode] = useState(false);
  const [media, setMedia] = useState<Record<string, Record<string, unknown> | null>>({});
  const recordMap = useMemo(() => new Map(dailyRecords.map((record) => [record.date, record])), [dailyRecords]);
  const recordMonths = useMemo(() => [...new Set(dailyRecords.map((record) => record.date.slice(0, 7)))].sort(), [dailyRecords]);
  const position = yearPosition(date);
  const currentPosition = today ? yearPosition(today) : null;
  const elapsed = today ? calendarDay(today) - calendarDay(date) : null;
  const months = useMemo(() => [shiftCalendarMonth(month, -1), month], [month]);
  const hasVisibleRecords = months.some((key) => recordMonths.includes(key));
  const year = Number(month.slice(0, 4));
  const viewedYear = today ? calendarYearPosition(year, today) : null;
  function annualLink(value: string) {
    const url = `/annual-review/${value}`;
    return url in updatedAtByPermalink ? url : annualReviews.find(review => review.year === value)?.to;
  }
  const yearLink = annualLink(String(year));
  const firstYear = Math.min(position.year, Number(recordMonths[0]?.slice(0, 4) ?? position.year));
  const lastYear = Math.max(position.year, currentPosition?.year ?? position.year, Number(recordMonths.at(-1)?.slice(0, 4) ?? position.year));

  useEffect(() => setMonth(date.slice(0, 7)), [date]);
  useEffect(() => {
    const query = window.matchMedia('(hover: none), (pointer: coarse)');
    const update = () => setTouchMode(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (mobile || window.matchMedia('(max-width: 1279px)').matches) return;
    const controller = new AbortController();
    setMedia({});
    months.forEach((key) => {
      if (!recordMonths.includes(key)) {
        setMedia((previous) => ({...previous, [key]: {}}));
        return;
      }
      fetch(`https://feei.cn/media/${key.replace('-', '/')}/index.json`, {signal: controller.signal})
        .then(async (response) => {
          if (!response.ok) throw new Error('Media unavailable');
          const data = await response.json();
          if (!data.days || typeof data.days !== 'object' || Array.isArray(data.days)) throw new Error('Invalid media index');
          return data.days as Record<string, unknown>;
        })
        .then((days) => { if (!controller.signal.aborted) setMedia((previous) => ({...previous, [key]: days})); })
        .catch(() => { if (!controller.signal.aborted) setMedia((previous) => ({...previous, [key]: null})); });
    });
    return () => controller.abort();
  }, [months, recordMonths, mobile]);

  if (mobile) {
    return <div className={styles.sidebar} aria-label="日记时间与回顾">
      <DiaryMobileCalendar date={date} today={today} records={dailyRecords} annualLink={annualLink} />
      {today && <DiaryLifeTime today={today} readingDate={date} />}
    </div>;
  }

  return <div className={styles.sidebar} aria-label="日记时间与回顾">
    <section id={diaryCalendarId} className={styles.monthsSection} aria-label="年历与月历" tabIndex={-1}>
      <header className={styles.yearHeader}>
        <select aria-label="选择年份" className={styles.yearSelect} value={year}
          onChange={(event) => setMonth(`${event.target.value}${month.slice(4)}`)}>
          {Array.from({length: lastYear - firstYear + 1}, (_, index) => firstYear + index).map((value) =>
            <option key={value} value={value}>{value} 年</option>)}
        </select>
        {viewedYear && <span className={styles.timePercent}>全年 {viewedYear.percent.toFixed(1)}%</span>}
        {yearLink && <Link to={yearLink} aria-label={`查看 ${year} 全年`}>全年 ↗</Link>}
      </header>
      <div className={styles.yearMonthGrid} role="group" aria-label={`${year} 年各月进度，选择月份查看日历`}>
        {Array.from({length: 12}, (_, index) => {
          const key = `${year}-${String(index + 1).padStart(2, '0')}`;
          const total = daysInCalendarMonth(key);
          const day = today ? Math.max(0, Math.min(total, calendarDay(today) - calendarDay(`${key}-01`) + 1)) : 0;
          return <button key={key} type="button"
            aria-label={`${year} 年 ${index + 1} 月，已过 ${day} 天，共 ${total} 天，${recordMonths.includes(key) ? '有日记' : '暂无日记'}`}
            aria-pressed={key === month} aria-current={key === today.slice(0, 7) ? 'date' : undefined}
            data-reading-month={key === date.slice(0, 7) || undefined} onClick={() => setMonth(key)}>
            <span>{index + 1}</span>
            <i className={styles.monthTrack} aria-hidden="true"><i style={{width: `${day / total * 100}%`}} /></i>
          </button>;
        })}
      </div>
      <div className={styles.calendarToolbar}>
        {viewedYear && <span className={styles.yearAsOf}>已过 {viewedYear.day} / {viewedYear.total} 天</span>}
        <div className={styles.quickMonths}>
          {today && month !== today.slice(0, 7) && <button type="button" aria-label="跳到今天所在月份" onClick={() => setMonth(today.slice(0, 7))}>今天</button>}
          {month !== date.slice(0, 7) && <button type="button" aria-label="返回日记月份" onClick={() => setMonth(date.slice(0, 7))}>日记月</button>}
        </div>
        <div className={styles.monthNavigation}>
          <button type="button" aria-label="上个月" disabled={month <= `${firstYear}-01`} onClick={() => setMonth(shiftCalendarMonth(month, -1))}><Arrow /></button>
          <button type="button" aria-label="下个月" disabled={month >= `${lastYear}-12`} onClick={() => setMonth(shiftCalendarMonth(month, 1))}><Arrow next /></button>
        </div>
      </div>
      <div className={styles.calendars}>{months.map((month) => {
        const [year, monthNumber] = month.split('-').map(Number);
        const count = dailyRecords.filter((record) => record.date.startsWith(month)).length;
        const leadingBlanks = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
        const adjacent = adjacentRecordedMonths(recordMonths, month);
        const mediaStatus = !(month in media) ? 'loading' : media[month] === null ? 'unavailable' : 'ready';
        return (
          <section className={styles.calendar} key={month} aria-labelledby={`${id}-month-${month}`}>
            <header className={styles.calendarHeader}>
              <h2 id={`${id}-month-${month}`}><time dateTime={month}>{year} 年 {monthNumber} 月</time></h2>
              <span className={styles.recordCount}>
                {count} 天记录{count > 0 && mediaStatus === 'unavailable' && ' · 仅正文'}
              </span>
            </header>
            <div className="annual-calendar__weekdays" aria-hidden="true">{['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>{day}</span>)}</div>
            <div className="annual-calendar__days">
              {Array.from({length: leadingBlanks}, (_, index) => <i key={`blank-${index}`} aria-hidden="true" />)}
              {Array.from({length: daysInCalendarMonth(month)}, (_, index) => {
                const day = index + 1;
                const key = `${month}-${String(day).padStart(2, '0')}`;
                const record = recordMap.get(key);
                const future = Boolean(today && key > today);
                const extra = measureMedia(media[month]?.[key]);
                const base = record?.metrics ?? {characters: 0, images: 0, videos: 0};
                const metrics = {...base, images: base.images + extra.images, videos: base.videos + extra.videos};
                const className = `annual-calendar__day ${styles.day}${key === today ? ` ${styles.today}` : ''}${future ? ` ${styles.future}` : ''}`;
                return record ? <AnnualDayPreview key={key} record={record} metrics={metrics} mediaStatus={mediaStatus} touchMode={touchMode} current={key === date} today={key === today}
                  className={`${className} annual-calendar__day--recorded annual-calendar__heat-${intensityLevel(metrics)}`}>
                  <span aria-hidden="true">{day}</span>
                </AnnualDayPreview> : <span key={key} className={className} aria-label={`${key}：${key === today ? '今天，暂无记录' : future ? '尚未到来' : '暂无记录'}`}><span aria-hidden="true">{day}</span></span>;
              })}
            </div>
            {count === 0 && <div className={styles.emptyMonth}>
              <p>{today && month > today.slice(0, 7) ? '这个月尚未到来' : '本月暂无记录'}</p>
              <div>{adjacent.previous && <button type="button" aria-label={`跳到上个有记录月份 ${adjacent.previous}`} onClick={() => setMonth(adjacent.previous!)}>← 上个记录月</button>}
                {adjacent.next && <button type="button" aria-label={`跳到下个有记录月份 ${adjacent.next}`} onClick={() => setMonth(adjacent.next!)}>下个记录月 →</button>}</div>
            </div>}
          </section>
        );
      })}</div>
      <div className={styles.calendarLegend}>
        {hasVisibleRecords && (
          <div className={styles.legend}>
            <Popover.Root lazyMount unmountOnExit positioning={{placement: 'top', strategy: 'fixed', gutter: 8, hideWhenDetached: true}}>
              <Popover.Trigger asChild><button type="button" className={styles.legendHelp} aria-label="查看内容量说明">内容量 ⓘ</button></Popover.Trigger>
              <Portal><Popover.Positioner><Popover.Content className={styles.explanation}>
                <Popover.Title>灰阶表示内容量</Popover.Title>
                <p>按正文文字、图片和视频的数量分为四档。内容越多，对比越鲜明。深色主题反向显示。</p>
                <p>打开日期摘要可查看具体数量。媒体统计加载中或暂不可用时，颜色按正文计算。</p>
                <Popover.CloseTrigger className={styles.explanationClose} aria-label="关闭内容量说明">×</Popover.CloseTrigger>
              </Popover.Content></Popover.Positioner></Portal>
            </Popover.Root>
            <span>少</span>{[1, 2, 3, 4].map((level) => <i key={level} className={`annual-calendar__heat-${level}`} aria-hidden="true" />)}<span>多</span>
          </div>
        )}
        <span className={styles.dateKey}><i className={styles.todayKey} aria-hidden="true" />今天</span>
        <span className={styles.dateKey}>
          <i className={styles.currentKey} aria-hidden="true" />正在阅读
          <time dateTime={date}>{date.replaceAll('-', '.')}</time>
          {elapsed !== null && <span>· {elapsed > 0 ? `距今 ${elapsed.toLocaleString('zh-CN')} 天` : elapsed === 0 ? '写于今天' : `还有 ${-elapsed} 天`}</span>}
        </span>
      </div>
    </section>
    {today && <DiaryLifeTime today={today} readingDate={date} />}
  </div>;
}
