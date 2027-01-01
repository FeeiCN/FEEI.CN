import {launch} from 'chrome-launcher';
import lighthouse from 'lighthouse';
import {preview} from './reading_preview.mjs';
import {percentile} from './reading_metrics.mjs';

const site = await preview(process.argv[2]);
const pages = process.argv[2] ? [site.url] : [new URL('/', site.url), site.url];
const budgets = {performance: 90, LCP: 2500, TBT: 300, CLS: 0.1};
const goals = {performance: 98, LCP: 1500, TBT: 150};
const misses = (row, thresholds) => Object.entries(thresholds).filter(([key, value]) =>
  key === 'performance' ? row[key] < value : row[key] > value).map(([key]) => key);

async function measure(page) {
  const chrome = await launch({chromeFlags: ['--headless=new', '--disable-extensions']});
  try {
    const {lhr} = await lighthouse(page.href, {
      port: chrome.port, logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
    });
    const {categories, audits, runtimeError, runWarnings} = lhr;
    if (runtimeError || audits['http-status-code']?.score === 0) throw new Error(runtimeError?.message || '页面未正常返回');
    for (const warning of runWarnings) console.warn(warning);
    const row = {
      ...Object.fromEntries(Object.entries(categories).map(([name, item]) => [name, Math.round(item.score * 100)])),
      LCP: Math.round(audits['largest-contentful-paint'].numericValue),
      TBT: Math.round(audits['total-blocking-time'].numericValue),
      CLS: audits['cumulative-layout-shift'].numericValue,
      KiB: Math.round(audits['total-byte-weight'].numericValue / 1024),
    };
    if (!Object.values(row).every(Number.isFinite)) throw new Error('Lighthouse 指标缺失');
    return row;
  } finally {
    await chrome.kill();
  }
}

try {
  for (const page of pages) {
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await measure(page));
    const median = Object.fromEntries(Object.keys(runs[0]).map(key => [key, percentile(runs.map(row => row[key]), 0.5)]));
    console.log('Lighthouse 移动端实验室测试', page.href, 'LCP 和 TBT 单位为毫秒');
    console.table({...runs, median});
    const targets = misses(median, goals);
    if (targets.length) console.log('待优化', targets.join('、'));
    const failures = misses(median, budgets);
    if (failures.length) {
      console.error('超出性能预算', failures.join('、'));
      process.exitCode = 1;
    }
  }
} finally {
  site.close();
}
