import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';

export function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

export function summarize(samples) {
  const results = new Map();
  for (const row of samples) {
    const match = /^(home|article|other) (mobile|desktop) (LCP|CLS|INP) (\d{1,6})$/.exec(row);
    if (!match) continue;
    const [, page, device, metric, raw] = match;
    const key = [page, device, metric].join(' ');
    if (!results.has(key)) results.set(key, []);
    results.get(key).push(Number(raw) / (metric === 'CLS' ? 1000 : 1));
  }
  return [...results].sort(([a], [b]) => a.localeCompare(b)).map(([key, values]) => {
    const [page, device, metric] = key.split(' ');
    const p75 = percentile(values, 0.75);
    const limit = {LCP: 2500, INP: 200, CLS: 0.1}[metric];
    return {page, device, metric, samples: values.length, p75, unit: metric === 'CLS' ? '' : 'ms', limit};
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lines = [];
  for await (const line of createInterface({input: process.stdin})) lines.push(line);
  const rows = summarize(lines);
  if (rows.length) console.table(rows);
  else console.log('暂无有效的网页性能样本');
}
