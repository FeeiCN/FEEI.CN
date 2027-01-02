import {beijing, errors, type Run} from './activity';

export const states = ['通过', '异常', '进行中', '其他'] as const;
export const ranges = ['今日', '近 24 小时', '近 7 天'] as const;
export type Range = typeof ranges[number];
export function category(status: string) {
  if (['成功', '无更新'].includes(status)) return 0;
  if (errors.has(status)) return 1;
  if (['排队中', '运行中', '等待中'].includes(status)) return 2;
  return 3;
}

export function chartData(rows: Run[], range: Range, day: string, generated: string) {
  const hourly = range !== '近 7 天';
  const step = (hourly ? 1 : 24) * 3600000;
  const midnight = Date.parse(day + 'T00:00:00+08:00');
  const hour = Math.floor(Date.parse(generated) / step) * step;
  const count = hourly ? 24 : 7;
  const start = range === '今日' ? midnight : hourly ? hour - 23 * step : midnight - 6 * step;
  const bins = Array.from({length: count}, (_, i) => {
    const at = start + i * step;
    const time = beijing(new Date(at).toISOString());
    return {at, label: hourly ? time.slice(11, 13) : time.slice(5, 10),
      title: hourly ? time.slice(5) + '–' + time.slice(11, 13) + ':59' : time.slice(5, 10),
      future: at > Date.parse(generated), counts: [0, 0, 0, 0], rows: [] as Run[]};
  });
  const totals = [0, 0, 0, 0];
  for (const row of rows) {
    const bin = bins[Math.floor((Date.parse(row.at) - start) / step)];
    if (!bin || bin.future) continue;
    const state = category(row.status);
    bin.counts[state]++;
    bin.rows.push(row);
    totals[state]++;
  }
  const finished = totals[0] + totals[1];
  const rate = finished ? Math.round(totals[0] * 100 / finished) + '%' : '—';
  const peak = Math.max(1, ...bins.map(b => b.rows.length));
  const unit = peak < 10 ? 1 : peak < 50 ? 5 : 10;
  return {bins, totals, rate, total: totals.reduce((a, b) => a + b, 0), ceiling: Math.ceil(peak / unit) * unit};
}

export function recentTrend(runs: Run[]) {
  const latest = runs.slice(0, 10);
  const counts = [0, 0, 0, 0];
  for (const row of latest) counts[category(row.status)]++;
  const decided = counts[0] + counts[1];
  const slots = Array.from({length: 10}, (_, i) => latest[9 - i] as Run | undefined);
  return {slots, latest, passed: counts[0], decided};
}
