import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {brotliDecompressSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import lazyRoutes from './lazy_routes_loader.cjs';
import readingVersion from './reading_version_loader.cjs';
import {compileStyles, inlineStyles, optimizeStyles, originalHtml} from './reading_styles.cjs';
import {summarize} from './reading_metrics.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import createJiti from 'jiti';
import sharp from 'sharp';
import {renderCard} from './render_article_cards.mjs';

const load = createJiti(import.meta.url);
const {titleSuggestions} = load('../src/utils/suggestTitles.ts');
const {articleTools} = load('../src/utils/articleTools.ts');
const {articleHistory, articleHistories} = load('../plugins/articleHistory.ts');
const {responsiveImage} = load('../plugins/responsiveImages.ts');

test('拼音、首字母和错字只提供有限的标题候选', () => {
  const suggest = titleSuggestions([{t: '安全体系设计', py: 'anquantixisheji', initials: 'aqtxsj'},
    {t: 'Cloudflare 客服工单外泄'}]);
  for (const q of ['anquan tixi', 'AQTX', '安全体系设记']) assert.equal(suggest(q)[0].t, '安全体系设计');
  assert.match(suggest('Cloudfare')[0].t, /Cloudflare/);
  for (const q of ['aq', 'asdfghjk', '123456']) assert.deepEqual(suggest(q), []);
});

test('保留显式封面，排除未公开、个人记录和动态页面', () => {
  const doc = {source: '@site/docs/01-网络安全/文章.md', permalink: '/security-design/'};
  assert.equal(articleTools(doc, {}).cover, '/img/share/articles/security-design.png');
  assert.equal(articleTools(doc, {image: '/custom.png'}).cover, undefined);
  for (const extra of [{source: '@site/docs/05-吴飞飞/文章.md'}, {source: doc.source + 'x'}, {draft: true}, {unlisted: true}]) {
    const tools = articleTools({...doc, ...extra}, {});
    assert.ok(!tools.history && !tools.cover);
  }
});

test('历史变更不包含移除的正文，也不跨越未公开版本', t => {
  const dir = mkdtempSync(join(tmpdir(), 'article-history-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], {cwd: dir, stdio: 'ignore'});
  git('init', '-q');
  for (const text of ['不公开', '原文', '新段落']) {
    writeFileSync(join(dir, 'article.md'), '---\nslug: /article\nunlisted: ' + (text === '不公开') + '\n---\n# 标题\n' + text);
    git('add', 'article.md');
    git('commit', '-qm', 'test');
  }
  const data = articleHistory(dir, '@site/article.md');
  assert.equal(data.versions.length, 2);
  assert.deepEqual(data.lines, ['标题', '新段落']);
  assert.doesNotMatch(JSON.stringify(data), /不公开|原文/);
  assert.deepEqual(data.versions[1].ids, [0, 2]);
});

test('分享图尺寸与插图清单、实际文件匹配，保留放大原图', async () => {
  const image = await renderCard({title: '安全体系设计', section: '高等级安全体系', description: '文章摘要', slug: '/test'});
  const card = await sharp(image).metadata();
  assert.deepEqual([card.width, card.height], [1200, 630]);
  const root = 'static/img/responsive/';
  const index = JSON.parse(readFileSync(root + 'manifest.json', 'utf8'));
  for (const [path, {id, widths}] of Object.entries(index)) {
    const src = 'https://feei.cn' + path;
    const {properties} = responsiveImage(src);
    assert.equal(properties['data-original'], src);
    for (const width of widths) {
      const name = id + '-' + width + '.webp';
      assert.ok(properties.srcSet.includes(name + ' ' + width + 'w'));
      assert.equal((await sharp(root + name).metadata()).width, width);
    }
  }
});

test('按需创建并复用页面组件，保留预加载和移动导航查找入口', () => {
  const source = "[{path: '/test/', component: ComponentCreator('/test/', 'ac1'), exact: true}]";
  const transformed = lazyRoutes.call({resourcePath: 'routes.js'}, source);
  let calls = 0;
  const routes = runInNewContext(transformed, {ComponentCreator(path, hash) {
    calls++;
    return {preload: () => path + hash};
  }});
  assert.equal(routes[0].path, '/test/');
  assert.equal(calls, 0);
  assert.equal(routes[0].component.preload(), '/test/ac1');
  assert.equal(routes[0].component, routes[0].component);
  assert.equal(calls, 1);
  const entry = name => '[() => import("' + name + '"), "' + name + '", require.resolveWeak("' + name + '")]';
  const registry = lazyRoutes.call({resourcePath: 'registry.js'}, [entry('@site/docs/测试.md'), entry('@generated/docs.json')].join(',\n'));
  assert.equal(registry.match(/测试\.md/g).length, 2);
  assert.ok(registry.includes(entry('@generated/docs.json')));
});

test('直达文章先匹配当前路由，保留动态路由和大小写冲突的优先级', () => {
  function order(path, exact = true) {
    const source = `export default [{path: '/', routes: [
      {path: '${path}', exact: ${exact}, component: ComponentCreator('${path}', 'ab')},
      {path: '/current/', exact: true, sidebar: 'docs', component: ComponentCreator('/current/', 'cd')}
    ]}, {path: '*'}];`;
    const code = lazyRoutes.call({resourcePath: 'routes.js'}, source).replace('export default siteRoutes;', 'siteRoutes;');
    const routes = runInNewContext(code, {window: {location: {pathname: '/current/'}}});
    assert.equal(routes[1].path, '*');
    return routes[0].routes[0].path;
  }
  assert.equal(order('/article/'), '/current/');
  assert.equal(order('/章节/'), '/current/');
  assert.equal(order('/:id/'), '/:id/');
  assert.equal(order('/CURRENT'), '/CURRENT');
  assert.equal(order('/', false), '/');
});

test('顶栏跳过无关的静态路径，其余路径仍交给路由匹配', () => {
  const source = 'const activeDoc = activeVersion?.docs.find((doc) => !!matchPath(pathname, {path: doc.path})); activeDoc;';
  const code = lazyRoutes.call({resourcePath: 'docsClientUtils.js'}, source);
  const calls = [];
  const docs = ['/other', '/中文', '/:id', '/current'].map(path => ({path}));
  const found = runInNewContext(code, {
    activeVersion: {docs}, pathname: '/CURRENT/',
    matchPath(pathname, {path}) { calls.push(path); return path === '/current'; },
  });
  assert.deepEqual(calls, ['/中文', '/:id', '/current']);
  assert.equal(found, docs.at(-1));
});

test('文章只创建已匹配的路由元素，切换时保留独立的页面标识', () => {
  const source = `const currentDocRoute = docRoutes.find(route => route.path === pathname);
    const docElement = renderRoutes(docRoutes); docElement;`;
  const code = lazyRoutes.call({resourcePath: 'docsUtils.js'}, source);
  const docRoutes = [{path: '/a/'}, {path: '/b/'}];
  for (const {path: pathname} of docRoutes) {
    const rendered = runInNewContext(code, {docRoutes, pathname, renderRoutes: list => list});
    assert.equal(rendered.length, 1);
    assert.equal(rendered[0].key, pathname);
    assert.equal(rendered[0].path, pathname);
  }
});

test('首屏、键盘交互、后台和超时各路径都只启动一次，且维持脚本顺序', () => {
  const template = load('../plugins/readingTemplate.ts').default;
  const script = template.match(/<script>([\s\S]+?)<\/script>/)[1];
  for (const trigger of ['paint', 'keydown', 'pointerdown', 'visibilitychange', 'timeout', 'hidden', 'unsupported']) {
    const events = new Map();
    const urls = ['framework.js', 'runtime.js', 'main.js'];
    const scripts = [];
    class Observer {
      static supportedEntryTypes = ['paint'];
      constructor(callback) { events.set('paint', callback); }
      observe() {}
      disconnect() {}
    }
    const document = {
      hidden: trigger === 'hidden',
      querySelector: () => null,
      addEventListener: (name, callback) => events.set(name, callback),
      removeEventListener: name => events.delete(name),
      createElement: () => ({}),
      head: {
        querySelector: () => null,
        querySelectorAll: () => urls.map((src, index) => index === 0 ? {href: src} : {content: {firstElementChild: {src}}}),
        appendChild: node => scripts.push(node),
      },
    };
    runInNewContext(script, {
      document, window: {PerformanceObserver: trigger !== 'unsupported' && Observer}, PerformanceObserver: Observer,
      setTimeout: callback => events.set('timeout', callback), clearTimeout() {},
    });
    if (!['hidden', 'unsupported'].includes(trigger)) {
      assert.equal(scripts.length, 0);
      const paint = name => events.get('paint')({getEntriesByName: key => key === name ? [{name}] : []});
      paint('first-paint');
      assert.equal(scripts.length, 0);
      if (trigger !== 'paint') events.get(trigger)();
      paint('first-contentful-paint');
      events.get('timeout')();
    }
    assert.deepEqual(scripts.map(item => item.src), urls);
    assert.ok(scripts.every(item => item.async === false));
  }
});

test('各栏数据按需加载，公共包不携带所有文章摘要', () => {
  const data = JSON.stringify({version: {label: 'current', docs: {
    a: {id: 'a', title: '甲', description: '文章摘要', sidebar: 'one'},
    b: {id: 'b', title: '乙', sidebar: 'two'},
  }, docsSidebars: {one: [{docId: 'a'}], two: [{docId: 'b'}]}}});
  const transform = resourceQuery => readingVersion.call({resourcePath: 'index-123.json', resourceQuery}, data);
  assert.doesNotMatch(transform(''), /文章摘要|甲|乙/);
  assert.match(transform('?sidebar=one'), /甲/);
  assert.doesNotMatch(transform('?sidebar=one'), /文章摘要|乙/);
  assert.throws(() => transform('?sidebar=missing'), /未知侧栏/);
});

test('手机主菜单只保留首层条目，进入具体栏目后能还原原有次序和计数', () => {
  const {navigationIndex, menu, buildSection} = load('../src/theme/Navbar/MobileSidebar/Layout/model.ts');
  const link = (id, label) => ({type: 'link', docId: id, label, href: '/' + id});
  const category = {type: 'category', label: '专题', items: [link('detail', '文章正文')]};
  const entries = [{label: '安全', docId: 'intro'}, {label: '生活', items: [{label: '健康', sidebarId: 'health'}]}];
  const full = {docs: {intro: {sidebar: 'security'}}, docsSidebars: {
    security: [link('intro', '安全'), category],
    health: [link('health', '健康'), link('sport', '运动')],
  }};
  const navigation = {sections: navigationIndex(full, entries), latest: ''};
  assert.doesNotMatch(JSON.stringify(navigation), /文章正文|运动/);
  const [root] = menu({docs: {}, docsSidebars: {}}, entries, '', navigation);
  assert.equal(root.children[0].children[0].href, '/intro');
  const item = root.children[0].children[1];
  assert.equal(item.count, 1);
  const {entry, index} = item.deferred;
  assert.equal(buildSection(full, entry).children[index].children[0].label, '文章正文');
  const health = root.children[1].children[0];
  assert.equal(buildSection(full, health.deferred.entry).children[1].label, '运动');
  const path = menu(full, entries, '/detail', navigation);
  assert.equal(path.at(-1).label, '专题');
});

test('Brotli 页面解压后与首页、文章和普通路由的最终 HTML 一致', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'feei-br-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'assets/css'), {recursive: true});
  writeFileSync(join(dir, 'assets/css/styles.1234abcd.css'), 'body{color:black}');
  const routes = ['/', '/article/', '/other/'];
  for (const route of routes) {
    mkdirSync(join(dir, route), {recursive: true});
    writeFileSync(join(dir, route, 'index.html'), '<head><link rel=stylesheet href=/assets/css/styles.1234abcd.css /></head>' +
      (route === '/article/' ? '<article class=theme-doc-markdown>测试</article>' : route));
  }
  await optimizeStyles(dir, routes);
  for (const route of routes) {
    const file = join(dir, route, 'index.html');
    assert.deepEqual(brotliDecompressSync(readFileSync(file + '.br')), readFileSync(file));
    assert.equal(readFileSync(file, 'utf8').includes('data-feei-critical'), route !== '/other/');
  }
});

test('内联样式保留明暗主题和媒体规则，增量构建能还原原始入口', () => {
  const render = compileStyles('@layer base;@media(max-width:750px){.seen{color:red}.hidden{color:blue}}[data-theme=dark] .seen{color:white}');
  const html = '<link rel=stylesheet href=/assets/css/styles.12345678.css /><main class="seen extra">test</main>' +
    '<script>document.querySelector("style[data-feei-critical]")</script>';
  const initial = inlineStyles(html, render);
  assert.match(initial, /@layer base;@media.*seen/);
  assert.match(initial, /color:white/);
  assert.doesNotMatch(initial, /color:blue/);
  assert.match(initial, /<noscript><link rel=stylesheet/);
  assert.equal(originalHtml(initial), html);
  assert.equal(inlineStyles(initial, render), initial);
});

test('匿名指标按页面和设备分别计算第 75 百分位，忽略额外字段和非法样本', () => {
  const rows = summarize(['article mobile INP 15', 'article mobile INP 300', 'article mobile INP 100',
    'article mobile INP 55', 'home desktop CLS 52', 'home desktop CLS 1 invalid', 'unknown mobile LCP 50']);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].samples, 4);
  assert.equal(rows[0].p75, 100);
  assert.equal(rows[1].p75, 0.052);
});

test('历史缓存只复用未变文章，覆盖新提交、回退、未提交内容和损坏缓存', t => {
  const dir = mkdtempSync(join(tmpdir(), 'history-cache-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'docs'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], {cwd: dir, stdio: 'ignore'});
  git('init', '-q');
  const a = '@site/docs/中文 文章.md';
  const b = '@site/docs/b.md';
  const file = join(dir, 'docs/中文 文章.md');
  const state = join(dir, 'state');
  const loadHistory = () => articleHistories(dir, [a, b], state);
  const commit = text => {
    writeFileSync(file, '---\nslug: /a\n---\n' + text);
    git('add', 'docs');
    git('commit', '-qm', 'fixture');
  };
  writeFileSync(join(dir, 'docs/b.md'), 'B');
  commit('A');
  const first = loadHistory();
  assert.equal(first[a].data, null);
  assert.deepEqual(loadHistory(), first);
  commit('A\n第二段');
  commit('A');
  const updated = loadHistory();
  assert.ok(updated[a].data);
  assert.equal(updated[a].data, JSON.stringify(articleHistory(dir, a)));
  assert.deepEqual(updated[b], first[b]);
  writeFileSync(file, '本地改动');
  assert.equal(loadHistory()[a].data, JSON.stringify(articleHistory(dir, a)));
  git('restore', 'docs');
  writeFileSync(state + '.article-history-v1', '{');
  assert.deepEqual(loadHistory(), updated);
  git('checkout', '-q', 'HEAD~2');
  assert.deepEqual(loadHistory(), first);
});
