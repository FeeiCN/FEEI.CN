import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {chromium, expect} from '@playwright/test';
import {preview} from './reading_preview.mjs';

const require = createRequire(import.meta.url);
const vitals = await readFile(join(dirname(require.resolve('web-vitals')), 'web-vitals.iife.js'), 'utf8');
const site = await preview(process.argv[2]);
const errors = [];
const rows = ['测试甲', '测试乙'].map((stockName, index) => ({
  account: '示例', code: '0000' + index, stockName, tradeDate: '2026-01-02', listingDate: '2026-01-01',
  delta: 1, deltaText: '1 天', qty: 100, issuePrice: 10, price: 11, amount: 1100,
  pnl: index ? -20 : 100, pnlPct: index ? -2 : 10,
}));

function watchClientErrors(page) {
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('onRecoverableError')) errors.push(message.text());
  });
}

async function checkAccessibility(page, selector) {
  if (!await page.evaluate(() => Boolean(window.axe))) {
    await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
  }
  await page.locator(selector).first().evaluate(async element => {
    const animations = [];
    for (let el = element; el; el = el.parentElement) animations.push(...el.getAnimations());
    await Promise.allSettled(animations.map(animation => animation.finished));
  });
  const violations = await page.evaluate(async selector => {
    const {violations} = await window.axe.run(selector, {runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']});
    return violations.map(({id, impact, nodes}) => [id, impact, nodes[0].target, nodes[0].failureSummary]);
  }, selector);
  for (const violation of violations) {
    console.warn(selector, ...violation);
    if (['critical', 'serious'].includes(violation[1])) errors.push(violation[0]);
  }
}

async function checkFirstTap(browser) {
  const page = await browser.newPage({
    viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true, colorScheme: 'dark',
  });
  watchClientErrors(page);
  const button = name => page.getByRole('button', {name, exact: true});
  const drawer = page.getByRole('dialog', {name: '导航'});
  const search = page.getByRole('combobox', {name: '搜索文章和章节'});
  const sidebars = () => page.evaluate(() => performance.getEntriesByType('resource')
    .filter(entry => entry.name.includes('/assets/js/sidebar-')).length);
  async function early(path, act) {
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const intercept = async route => { await hold; await route.continue(); };
    await page.route('**/assets/js/*.js', intercept);
    try {
      await page.goto(new URL(path, site.url).href, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('h1').first()).toBeVisible();
      assert.ok(await page.evaluate(() => !window.docusaurusRoot));
      await act();
    } finally {
      release();
      await page.unrouteAll({behavior: 'wait'});
    }
    await page.waitForFunction(() => window.docusaurusRoot && !window.feeiTakeSearch && !window.feeiTakeMenu);
  }
  await early('/security-design/', async () => {
    await button('切换导航栏').tap();
    await expect(drawer.getByRole('link', {name: '安全目标'})).toBeVisible();
  });
  await expect(drawer.getByRole('link', {name: '安全目标'})).toBeVisible();
  assert.equal(await sidebars(), 1);
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();
  await expect(button('切换导航栏')).toBeFocused();

  await early('/', async () => {
    await button('切换导航栏').tap();
    await expect(drawer.getByRole('link', {name: '精选阅读'})).toBeVisible();
    await page.keyboard.press('Escape');
  });
  await expect(drawer).not.toBeVisible();
  await button('切换导航栏').tap();
  const group = drawer.getByRole('button', {name: /健康幸福/});
  await expect(group).toBeVisible();
  assert.equal(await sidebars(), 0);
  await group.tap();
  await expect(drawer.getByRole('link', {name: '心理健康'})).toBeVisible();
  assert.equal(await sidebars(), 1);
  await page.keyboard.press('Escape');

  await early('/', async () => {
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button('搜索')).toBeFocused();
  });
  await expect(search).not.toBeVisible();

  await early('/security-design/', async () => {
    await button('搜索').tap();
    await expect(search).toBeFocused();
    await search.fill('安全体系');
    await search.evaluate(el => { window.firstInput = el; el.setSelectionRange(2, 2); });
  });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('安全体系');
  await expect(page.getByRole('option').first()).toBeVisible();
  await checkAccessibility(page, '#quick-search');
  assert.ok(await search.evaluate(el => el === window.firstInput && el.selectionStart === 2));
  await page.keyboard.press('Escape');
  await expect(button('搜索')).toBeFocused();

  await early('/security-design/', async () => {
    await button('本页目录').tap();
    const link = page.getByRole('navigation', {name: '本页章节'}).getByRole('link').first();
    const hash = await link.evaluate(el => el.hash);
    assert.ok(hash);
    await link.tap();
    await expect.poll(() => new URL(page.url()).hash).toBe(hash);
  });
  const diaryRequests = () => page.evaluate(() => performance.getEntriesByType('resource')
    .filter(entry => entry.name.includes('/assets/js/diary.')).length);
  assert.equal(await diaryRequests(), 0);
  await page.route('**/data/**', route => route.abort());
  await page.goto(site.url.origin, {waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => window.docusaurusRoot && !window.feeiTakeMenu);
  await page.evaluate(() => { window.readingRoot = window.docusaurusRoot; });
  await button('切换导航栏').tap();
  await drawer.getByRole('link', {name: '最新日记'}).tap();
  await expect(page.locator('[aria-label="日记时间与回顾"]')).toHaveCount(1);
  assert.ok(await page.evaluate(() => window.readingRoot && window.readingRoot === window.docusaurusRoot));
  assert.equal(await diaryRequests(), 1);
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => window.docusaurusRoot && !window.feeiTakeSearch);
  await expect(page.locator('[aria-label="日记时间与回顾"]')).toHaveCount(1);
  assert.equal(await diaryRequests(), 1);
  await page.goto(new URL('/404.html', site.url).href, {waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => window.docusaurusRoot);
  await expect(page.locator('h1').first()).toHaveText('找不到页面');
  await page.close();
  console.log('入口脚本暂停时的首次点击、输入和章节跳转通过');
}

async function check(browser, width, height, dark) {
  const mobile = width < 768;
  const page = await browser.newPage({
    viewport: {width, height}, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce',
    colorScheme: dark ? 'dark' : 'light', permissions: ['clipboard-read', 'clipboard-write'],
  });
  page.setDefaultTimeout(10000);
  watchClientErrors(page);
  const button = name => page.getByRole('button', {name, exact: true});
  const goto = path => page.goto(new URL(path, site.url).href, {waitUntil: 'domcontentloaded'});
  await page.addInitScript({content: vitals + '\nwindow.webVitals = webVitals;\n(' + (() => {
    window.readingMetrics = {};
    for (const key of ['onCLS', 'onINP', 'onLCP']) {
      window.webVitals[key](metric => { window.readingMetrics[metric.name] = metric.value; }, {reportAllChanges: true});
    }
  }).toString() + ')()'});
  await page.route('**/data/**', route => {
    if (new URL(route.request().url()).pathname === '/data/hk-ipo/data.json') {
      return route.fulfill({json: {rows, trades: [], summary: {totalCount: 2, totalPnl: 80, currency: 'HKD'}}});
    }
    return route.abort();
  });
  if (!process.argv[2]) {
    await page.route('https://feei.cn/img/responsive/*', route => {
      const file = new URL(route.request().url()).pathname.split('/').pop();
      return route.fulfill({path: 'build/img/responsive/' + file, contentType: 'image/webp'});
    });
  }
  await goto('/security-design/');
  await page.waitForFunction(() => window.docusaurusRoot);
  const entries = await page.evaluate(() => Array.from(document.head.querySelectorAll('[data-feei-entry]'), entry => {
    const src = entry.href || entry.content.firstElementChild.getAttribute('src');
    return {preload: entry.rel === 'preload', count: performance.getEntriesByName(new URL(src, document.baseURI).href).length};
  }));
  assert.ok(entries.length > 0);
  assert.equal(entries.filter(entry => entry.preload).length, 0);
  await expect(page.locator('link[data-feei-sheet]')).toHaveAttribute('rel', 'stylesheet');
  assert.ok(entries.every(entry => entry.count === 1), '入口脚本应只下载一次');
  await expect(page.locator('html')).toHaveAttribute('data-theme', dark ? 'dark' : 'light');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/articles\/security-design.png$/);
  const initialSidebars = await page.evaluate(() => performance.getEntriesByType('resource')
    .map(entry => new URL(entry.name).pathname).filter(path => path.includes('/assets/js/sidebar-')));
  assert.equal(initialSidebars.length, 1);
  assert.match(initialSidebars[0], /sidebar-securityEngineeringSidebar\./);
  assert.equal(await page.locator('link[href*="/formulas."]').count(), 0);
  if (mobile) {
    await button('切换导航栏').click();
    const drawer = page.getByRole('dialog', {name: '导航'});
    await expect(drawer.getByRole('link', {name: '安全目标'})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
  }
  const picture = page.locator('article img[srcset*="/img/responsive/"]').first();
  await picture.scrollIntoViewIfNeeded();
  await expect.poll(() => picture.evaluate(el => el.naturalWidth > 0 && el.currentSrc.includes('/img/responsive/'))).toBe(true);
  await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
  const menu = async () => {
    if (mobile) await button('本页目录').click();
    await button('更多操作').click();
    const popup = page.getByRole('menu');
    await expect(popup).toBeVisible();
    await expect.poll(async () => {
      const rect = await popup.boundingBox();
      return rect && rect.y >= -1 && rect.y + rect.height <= height + 1;
    }).toBe(true);
  };
  await menu();
  await checkAccessibility(page, '[role="menu"]');
  await page.getByRole('menuitem', {name: '文章导图'}).click();
  const map = page.locator('[data-view="map"]');
  const links = map.locator('svg a');
  await expect(links.first()).toBeVisible();
  const collapsed = await links.count();
  await button('展开').click();
  await expect.poll(() => links.count()).toBeGreaterThan(collapsed);
  await button('收起').click();
  await expect.poll(() => links.count()).toBeLessThanOrEqual(collapsed);
  await button('适配').click();
  await checkAccessibility(page, '[data-view="map"]');
  await expect(links.first()).toHaveAccessibleName(/.+/);
  const anchor = await links.first().getAttribute('href');
  await links.first().click();
  await expect(map).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toBe(anchor);
  await menu();
  if (await page.getByRole('menuitem', {name: '版本对比'}).count()) {
    await page.getByRole('menuitem', {name: '版本对比'}).click();
    await expect(page.getByRole('region', {name: '正文变更'})).toBeVisible();
    await checkAccessibility(page, '[data-view="changes"]');
    await page.keyboard.press('Escape');
    await expect(button(mobile ? '本页目录' : '更多操作')).toBeFocused();
    await menu();
  }
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', {name: '下载分享图'}).click();
  const file = await download;
  assert.match(file.suggestedFilename(), /\.png$/);
  assert.equal(await file.failure(), null);
  await page.keyboard.press('Escape');
  await button('搜索').click();
  const search = page.getByRole('combobox', {name: '搜索文章和章节'});
  for (const [query, result] of [['aqtx', '安全体系设计'], ['安全体系设记', '安全体系设计'], ['Cloudfare', 'Cloudflare']]) {
    await search.fill(query);
    await expect(page.getByRole('option').first()).toContainText(result);
  }
  await page.keyboard.press('Escape');
  console.log(width, dark ? '深色' : '浅色', '本次交互 Web Vitals', await page.evaluate(() => window.readingMetrics));
  const next = page.locator('nav a[rel="next"]').first();
  const target = await next.getAttribute('href');
  assert.ok(target);
  await page.evaluate(() => { window.readingRoot = window.docusaurusRoot; });
  await next.click();
  await expect.poll(() => new URL(page.url()).pathname).toBe(new URL(target, site.url).pathname);
  await expect(page.locator('article h1').first()).not.toHaveText('安全体系设计');
  await page.goBack();
  await expect(page.locator('article h1').first()).toHaveText('安全体系设计');
  assert.ok(await page.evaluate(() => window.readingRoot && window.readingRoot === window.docusaurusRoot));
  await goto('/');
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button('搜索')).toBeFocused();
  await page.waitForFunction(() => window.docusaurusRoot && !window.feeiTakeSearch);
  await page.getByRole('tab', {name: '精选阅读'}).click();
  await expect(page.locator('[role="tabpanel"][aria-label="三篇精选阅读"]')).toBeVisible();
  assert.ok(await page.evaluate(() => Array.from(document.querySelectorAll('.footer-beian-link, .footer-copyright'))
    .every(el => el.getBoundingClientRect().right <= innerWidth + 1 && parseFloat(getComputedStyle(el).fontSize) >= 12)));
  await page.getByRole('tab', {name: '概览'}).click();
  await page.locator('main a[href="/about/"]').first().click();
  await expect(page.locator('article h1').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource')
    .some(entry => entry.name.includes('/sidebar-about')))).toBe(true);
  await goto('/autossh/');
  const block = page.locator('div.theme-code-block:has([data-highlight="shiki"])').first();
  await expect(block).toBeVisible();
  await block.hover();
  await block.locator('button[aria-label*="复制"]').first().click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied.trim(), (await block.locator('code').textContent()).trim());
  if (mobile) {
    const wrap = page.locator('.theme-code-block:has([data-highlight="shiki"]) button[aria-label*="换行"]').first();
    await wrap.click();
    await expect(page.locator('code[data-highlight="shiki"][style*="pre-wrap"]').first()).toBeVisible();
  }
  await goto('/hk-ipo-data/');
  const table = page.getByRole('table', {name: '港股打新交易明细'});
  await expect(table.locator('tbody tr')).toHaveCount(2);
  if (mobile) await expect(table.locator('th')).toHaveCount(3);
  await table.getByRole('button', {name: '盈亏', exact: true}).click();
  await expect(table.locator('[aria-sort]')).toHaveCount(1);
  const first = table.locator('tbody tr').first();
  const initial = await first.textContent();
  await table.getByRole('button', {name: '盈亏', exact: true}).click();
  await expect(first).not.toHaveText(initial);
  await page.getByRole('searchbox', {name: '筛选交易'}).fill('00001');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await table.getByRole('button', {name: '测试乙'}).click();
  await expect(table.locator('dl')).toContainText('示例');
  await button('显示列').click();
  await page.getByRole('checkbox', {name: '代码'}).click();
  await checkAccessibility(page, '[aria-label="港股打新交易明细"]');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.close();
}

let browser;
try {
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || (existsSync(chromium.executablePath()) ? undefined : 'chrome'),
  });
  const staticPage = await browser.newPage({javaScriptEnabled: false, viewport: {width: 390, height: 844}});
  await staticPage.goto(new URL('/security-design/', site.url).href, {waitUntil: 'domcontentloaded'});
  await expect(staticPage.locator('article h1').first()).toHaveText('安全体系设计');
  await expect(staticPage.locator('.theme-doc-markdown p').first()).toBeVisible();
  await expect(staticPage.locator('style[data-feei-critical]')).toHaveCount(1);
  await staticPage.goto(new URL('/ai-model-alignment-output-security/', site.url).href);
  await expect(staticPage.locator('link[href*="/formulas."]')).toHaveCount(1);
  await expect(staticPage.locator('.katex .katex-mathml').first()).toHaveCSS('position', 'absolute');
  await staticPage.close();
  if (!process.argv[2]) await checkFirstTap(browser);
  for (const size of [[1360, 850, false], [390, 844, true], [320, 568, false]]) await check(browser, ...size);
  assert.deepEqual(errors, []);
  console.log('桌面、手机和窄屏检查通过');
} finally {
  site.close();
  await browser?.close();
}
