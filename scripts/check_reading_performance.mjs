import {launch} from 'chrome-launcher';
import lighthouse from 'lighthouse';

import {preview} from './reading_preview.mjs';

const site = await preview(process.argv[2]);
let chrome;
try {
  chrome = await launch({chromeFlags: ['--headless=new', '--disable-extensions']});
  const result = await lighthouse(site.url.href, {
    port: chrome.port, logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
  });
  const {categories, audits, runtimeError, runWarnings, finalDisplayedUrl} = result.lhr;
  if (runtimeError || audits['http-status-code']?.score === 0) {
    throw new Error(runtimeError?.message || '页面未正常返回');
  }
  console.log('Lighthouse 移动端实验室测试', finalDisplayedUrl);
  for (const warning of runWarnings) console.warn(warning);
  console.table(Object.fromEntries(Object.values(categories).map(c => [c.title, Math.round(c.score * 100)])));
  for (const id of ['largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'total-byte-weight']) {
    console.log(audits[id].title, audits[id].displayValue);
  }
  const diagnostics = Object.values(audits).filter(item => item.score !== null && item.score < 0.9 && item.displayValue);
  for (const audit of diagnostics.slice(0, 8)) console.log(audit.id, audit.displayValue);
} finally {
  site.close();
  await chrome?.kill();
}
