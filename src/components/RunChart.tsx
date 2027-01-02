import React, {useState} from 'react';
import {beijing, type Feed, type Task} from '../utils/activity';
import {category, chartData, ranges, states, type Range} from '../utils/runChart';
import css from './RunChart.module.css';

const paint = (i: number) => 'var(--run-' + i + ')';
const breakdown = (counts: number[]) => states.map((name, i) => name + ' ' + counts[i]).join('，');

export default function RunChart({feed, day, tasks}: {feed: Feed; day: string; tasks: Task[]}) {
  const [range, setRange] = useState<Range>('今日');
  const [name, setName] = useState('');
  const [filter, setFilter] = useState(-1);
  const [slot, setSlot] = useState<number>();
  const [hover, setHover] = useState<number>();
  const [limit, setLimit] = useState(6);
  const rows = name ? tasks.find(t => t.plan.name === name)?.runs || [] : feed.rows;
  const {bins, totals, total, rate, ceiling} = chartData(rows, range, day, feed.generated);
  const finished = totals[0] + totals[1];
  const selected = bins.find(b => b.at === slot);
  const preview = bins.find(b => b.at === hover) || selected;
  const detail = selected || filter >= 0;
  const matched = detail ? (selected ? selected.rows : bins.flatMap(b => b.rows))
    .filter(r => filter < 0 || category(r.status) === filter)
    .sort((a, b) => b.at.localeCompare(a.at)) : [];
  function clear() {
    setSlot(undefined);
    setHover(undefined);
    setFilter(-1);
    setLimit(6);
  }
  return <section className={css.chart} aria-label="运行状态图">
    <div className={css.toolbar}>
      <select aria-label="选择图表任务" value={name} onChange={e => {clear(); setName(e.target.value);}}>
        <option value="">全部任务</option>
        {tasks.map(t => <option key={t.plan.key + t.plan.name}>{t.plan.name}</option>)}
      </select>
      <div className={css.ranges}>{ranges.map(r => <button type="button" key={r} aria-pressed={range === r}
        onClick={() => {clear(); setRange(r);}}>{r}</button>)}</div>
    </div>
    <div className={css.plot} key={range + name}>
      <div className={css.dial} aria-label={'成功率 ' + rate + '，共 ' + total + ' 次运行'}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle r="43" cx="50" cy="50" stroke="var(--run-line)"/>
          {totals.slice(0, 2).map((n, i) => n > 0 && <circle key={i} r="43" cx="50" cy="50" pathLength="100"
            stroke={paint(i)} strokeDasharray={n * 100 / finished + ' 100'}
            strokeDashoffset={-totals.slice(0, i).reduce((a, b) => a + b, 0) * 100 / finished}/>)}
        </svg>
        <div><strong>{rate}</strong><span>成功率</span></div>
      </div>
      <div className={css.trend}>
        <div className={css.caption}>
          <b>{total} 次运行</b><span>{preview ? preview.title + ' · ' + preview.rows.length + ' 次' : range === '近 7 天' ? '按日统计' : '按小时统计'}</span>
        </div>
        <div className={css.bars} onMouseLeave={() => setHover(undefined)}>
          <span className={css.axis}>{ceiling}</span>
          {bins.map((bin, index) => <button type="button" key={bin.at} disabled={bin.future}
            className={css.column} aria-label={bin.title + (bin.future ? ' 尚未同步' : '，' + breakdown(bin.counts))}
            aria-pressed={selected === bin} title={bin.title + ' · ' + breakdown(bin.counts)}
            onMouseEnter={() => setHover(bin.at)} onFocus={() => setHover(bin.at)} onBlur={() => setHover(undefined)}
            onClick={() => {setSlot(selected === bin ? undefined : bin.at); setLimit(6);}}>
            <span className={css.stack}>{bin.counts.map((n, i) => n > 0 && <i key={i}
              style={{height: (n * 100 / ceiling) + '%', backgroundColor: paint(i), opacity: filter < 0 || filter === i ? 1 : .18}}/>)}</span>
            {(bins.length === 7 || index % 4 === 0 || index === 23) && <span className={css.tick}>{bin.label}</span>}
          </button>)}
        </div>
      </div>
    </div>
    <div className={css.legend}>
      {states.map((s, i) => <button type="button" key={s} aria-pressed={filter === i}
        onClick={() => {setFilter(filter === i ? -1 : i); setLimit(6);}}>
        <i style={{backgroundColor: paint(i)}}/>{s} <b>{(preview?.counts || totals)[i]}</b>
      </button>)}
    </div>
    {detail && <div className={css.detail}>
      <div className={css.caption}><b role="status">{selected?.title || range} · {states[filter] || '全部状态'} · {matched.length} 次</b>
        <button type="button" onClick={clear}>清除选择</button></div>
      {matched.slice(0, limit).map((row, i) => <div className={css.row} key={i}>
        <time>{beijing(row.at).slice(5)}</time><span>{name || row.task || feed.workflows[row.key]}</span>
        <span><i style={{backgroundColor: paint(category(row.status))}}/>{row.status}</span>
      </div>)}
      {matched.length > limit && <button type="button" onClick={() => setLimit(limit + 12)}>显示更多</button>}
    </div>}
    <small>点选柱形或状态查看明细。成功率 = 通过 ÷（通过 + 异常），无更新计入通过。仅统计快照内记录，历史数据可能不完整。</small>
  </section>;
}
