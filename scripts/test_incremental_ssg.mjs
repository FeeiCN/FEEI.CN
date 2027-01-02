import {execFileSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import adapter from './incremental_ssg.cjs';
import renderCache from './render_cache.cjs';

const {htmlFile, rebase, restore, fingerprints} = adapter;
const oldFiles = ['/assets/css/styles.12345678.css', '/assets/js/runtime~main.12345678.js'];
const newFiles = oldFiles.map(s => s.replace('12345678', 'abcdef01'));
const html = `<link href=${oldFiles[0]}><script src="${oldFiles[1]}"></script>`;
const digest = text => createHash('sha256').update(text).digest('hex');

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feei-ssg-test-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return root;
}

test('reuse requires identical entry structure and safe document paths', () => {
  assert.equal(htmlFile('/previous', '/../no'), null);
  assert.equal(htmlFile('/previous', '/a/../b'), null);
  assert.equal(htmlFile('/previous', '/a/b/'), '/previous/a/b/index.html');
  assert.equal(rebase(html, oldFiles, newFiles), html.replaceAll('12345678', 'abcdef01'));
  assert.equal(rebase(html, oldFiles, newFiles.slice(1)), null);
  assert.equal(rebase(html + '<script src=/assets/js/widget.12345678.js>', oldFiles, newFiles), null);
});

test('reused HTML is independent from rollback and damaged inputs are rendered again', t => {
  const root = temp(t);
  const previous = path.join(root, 'before');
  const outDir = path.join(root, 'after');
  const source = htmlFile(previous, '/a');
  fs.mkdirSync(path.dirname(source), {recursive: true});
  fs.writeFileSync(source, html);
  const data = {metadata: {public: {}}, anchors: ['test'], links: []};
  const record = {id: 'same', data, htmlHash: digest(html), dataHash: digest(JSON.stringify(data))};
  const state = {entries: oldFiles, records: {'/a': record}};
  const reuse = (id = 'same') => restore({previous, outDir, routes: ['/a', '/new'], pages: {'/a': id}, entries: newFiles, state});
  assert.deepEqual(reuse(), {'/a': data});
  assert.equal(fs.readFileSync(source, 'utf8'), html);
  assert.equal(fs.readFileSync(htmlFile(outDir, '/a'), 'utf8'), html.replaceAll('12345678', 'abcdef01'));
  assert.deepEqual(reuse('changed'), {});
  fs.writeFileSync(source, 'truncated');
  assert.deepEqual(reuse(), {});
  fs.writeFileSync(source, html);
  data.links.push('bad');
  assert.deepEqual(reuse(), {});
  fs.unlinkSync(source);
  assert.deepEqual(reuse(), {});
});

test('page fingerprints include expanded sources, pagination, and sidebar dependencies', t => {
  const root = temp(t);
  const daily = path.join(root, 'home-records-plugin/default');
  fs.mkdirSync(daily, {recursive: true});
  fs.writeFileSync(path.join(daily, 'diary.json'), '{}');
  fs.writeFileSync(path.join(root, 'a.md'), 'body');
  fs.writeFileSync(path.join(daily, 'revisions.json'), '{}');
  const doc = {source: '@site/a.md', permalink: '/a', sidebar: 'one'};
  const version = {isLast: true, docs: [doc], sidebars: {one: [], two: []}};
  let include = '';
  const id = () => fingerprints({siteDir: root, generatedFilesDir: root, outDir: root,
    plugins: [{name: 'docusaurus-plugin-content-docs', content: {loadedVersions: [version]}}],
    siteConfig: {markdown: {preprocessor: ({fileContent}) => fileContent + include}},
  })['/a'];
  const first = id();
  assert.ok(first);
  doc.source = '@site/a.mdx';
  assert.equal(id(), undefined);
  doc.source = '@site/a.md';
  fs.writeFileSync(path.join(daily, 'revisions.json'), '{"/a":123}');
  assert.notEqual(id(), first);
  fs.writeFileSync(path.join(daily, 'revisions.json'), '{}');
  version.sidebars.two.push('other');
  assert.equal(id(), first);
  include = 'new standard text';
  assert.notEqual(id(), first);
  include = '';
  doc.next = {title: 'new title'};
  assert.notEqual(id(), first);
  delete doc.next;
  version.sidebars.one.push('new');
  assert.notEqual(id(), first);
});

test('the bundler tracks original Markdown even when only the included file changes', async () => {
  const {default: loader} = await import('./markdown_dependencies_loader.cjs');
  const files = [];
  const source = '<!-- @include "./原文/_标准.md" -->\n<!-- @include ../_法规.md -->';
  assert.equal(loader.call({resourcePath: '/docs/a/b.md', addDependency: file => files.push(file)}, source), source);
  assert.deepEqual(files, ['/docs/a/原文/_标准.md', '/docs/_法规.md']);
});

test('MDX edits permit Markdown reuse but never cache dynamic pages or bypass shared dependencies', t => {
  const root = temp(t);
  const stateFile = path.join(root, 'state.json');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], {cwd: root, encoding: 'utf8'}).trim();
  git('init', '-q');
  fs.mkdirSync(path.join(root, 'docs'));
  const commit = name => {
    fs.writeFileSync(path.join(root, name), 'content');
    git('add', name);
    git('commit', '-qm', 'fixture');
  };
  commit('docs/a.md');
  const head = git('rev-parse', 'HEAD');
  const state = {head, version: 1, shared: 'same'};
  fs.writeFileSync(stateFile, JSON.stringify(state));
  const cwd = process.cwd();
  try {
    process.chdir(root);
    commit('docs/page.mdx');
    assert.deepEqual(adapter.previousState(stateFile, head, 'same'), state);
    assert.equal(adapter.previousState(stateFile, head, 'changed'), null);
    fs.mkdirSync('scripts');
    for (const name of ['automation_tasks', 'continuous_improvement', 'conversation', 'test_automation_tasks']) {
      commit('scripts/' + name + '.py');
    }
    assert.deepEqual(adapter.previousState(stateFile, head, 'same'), state);
    assert.equal(adapter.previousState(stateFile, head, 'changed'), null);
    commit('scripts/build_compliance_ontology.py');
    assert.equal(adapter.previousState(stateFile, head, 'same'), null);
    git('revert', '--no-edit', 'HEAD');
    assert.deepEqual(adapter.previousState(stateFile, head, 'same'), state);
    commit('theme.ts');
    assert.equal(adapter.previousState(stateFile, head, 'same'), null);
  } finally {
    process.chdir(cwd);
  }
});

test('parallel restore verifies trailing-slash routes and rejects stale or damaged pages', async t => {
  const root = temp(t);
  const previous = path.join(root, 'previous');
  const outDir = path.join(root, 'out');
  const routes = Array.from({length: 12}, (_, i) => '/page-' + i + '/');
  const data = {metadata: {public: {}}, links: []};
  const record = {id: 'same', data, htmlHash: digest(html), dataHash: digest(JSON.stringify(data))};
  const pages = {};
  const state = {entries: oldFiles, records: {}};
  for (const route of routes) {
    const file = htmlFile(previous, route);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, route === routes[0] ? 'damaged' : html);
    state.records[route] = record;
    pages[route.slice(0, -1)] = route === routes[1] ? 'changed' : 'same';
  }
  const old = process.env.FEEI_PAGE_WORKERS;
  t.after(() => {
    if (old === undefined) delete process.env.FEEI_PAGE_WORKERS;
    else process.env.FEEI_PAGE_WORKERS = old;
  });
  process.env.FEEI_PAGE_WORKERS = 'true';
  const result = await adapter.restorePages({previous, outDir, routes, pages, entries: newFiles, state});
  assert.deepEqual(result, Object.fromEntries(routes.slice(2).map(route => [route, data])));
  for (const route of routes.slice(2)) {
    assert.equal(fs.readFileSync(htmlFile(outDir, route), 'utf8'), html.replaceAll('12345678', 'abcdef01'));
  }
});

test('parallel styles and Brotli output match serial output including the homepage', async t => {
  const {optimizeStyles, optimizeGroup} = await import('./reading_styles.cjs');
  const root = temp(t);
  const routes = ['/', '/a/', '/b/', '/c/', '/d/', '/e/', '/f/'];
  const markup = '<head><link rel=stylesheet href=/assets/css/styles.12345678.css /></head>';
  for (const name of ['serial', 'parallel']) {
    const dir = path.join(root, name);
    fs.mkdirSync(path.join(dir, 'assets/css'), {recursive: true});
    fs.writeFileSync(path.join(dir, 'assets/css/styles.12345678.css'), '.a{color:red}.b{color:blue}');
    for (const route of routes) {
      fs.mkdirSync(path.join(dir, route), {recursive: true});
      fs.writeFileSync(path.join(dir, route, 'index.html'), markup + '<div class="theme-doc-markdown a"></div>');
    }
  }
  await optimizeGroup(path.join(root, 'serial'), routes);
  const old = process.env.FEEI_PAGE_WORKERS;
  t.after(() => {
    if (old === undefined) delete process.env.FEEI_PAGE_WORKERS;
    else process.env.FEEI_PAGE_WORKERS = old;
  });
  process.env.FEEI_PAGE_WORKERS = 'true';
  await optimizeStyles(path.join(root, 'parallel'), routes);
  for (const route of routes) {
    for (const file of ['index.html', 'index.html.br']) {
      const read = name => fs.readFileSync(path.join(root, name, route, file));
      assert.deepEqual(read('parallel'), read('serial'));
    }
  }
});

test('render cache binds the payload to its inputs and tolerates damaged or inaccessible slots', t => {
  const {save, read} = renderCache;
  const root = temp(t);
  const file = path.join(root, 'slot');
  assert.equal(read(file, 'v1'), undefined);
  const value = {critical: '.a{}', br: Buffer.from('compressed')};
  save(file, 'v1', value);
  assert.deepEqual(read(file, 'v1'), value);
  assert.equal(read(file, 'v2'), undefined);
  const bytes = fs.readFileSync(file);
  bytes[bytes.length - 1] ^= 1;
  fs.writeFileSync(file, bytes);
  assert.equal(read(file, 'v1'), undefined);
  fs.truncateSync(file, 12);
  assert.equal(read(file, 'v1'), undefined);
  save(file, 'v2', value);
  assert.deepEqual(read(file, 'v2'), value);
  assert.equal(read(file, 'v1'), undefined);
  save(path.join(file, 'not-a-directory'), 'v2', value);
  save(root, 'blocked', value);
  assert.deepEqual(fs.readdirSync(root), ['slot']);
});

test('JS reuse excludes runtime chunks and checks source again after revision or compilation changes', t => {
  const dir = temp(t);
  const name = 'doc.1234.js';
  function compile({revision = 'a', fullHash = 'hash', salt = 'version', raw = 'input', runtime = false} = {}) {
    const taps = [];
    let hit = false;
    const asset = {name, source: {buffer: () => Buffer.from(raw)}, info: {}};
    const compilation = {
      fullHash,
      chunks: [{hash: 'chunk', files: [name], hasRuntime: () => runtime}],
      hooks: {processAssets: {tap: (_, fn) => taps.push(fn)}},
      getAssets: () => [asset],
      getAsset: () => asset,
      updateAsset(file, source, info) {
        assert.equal(file, name);
        assert.equal(source.bytes.toString(), raw.toUpperCase());
        assert.equal(info.minimized, true);
        hit = true;
      },
    };
    renderCache.clientPlugin({dir, salt, revision}).apply({
      webpack: {Compilation: {PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE: 400},
        sources: {RawSource: class { constructor(bytes) { this.bytes = bytes; } }}},
      hooks: {thisCompilation: {tap: (_, fn) => fn(compilation)}},
    });
    taps[0]();
    asset.info.minimized = true;
    asset.source = {buffer: () => Buffer.from(raw.toUpperCase())};
    taps[1]();
    return hit;
  }
  assert.equal(compile(), false);
  assert.equal(compile(), true);
  assert.equal(compile({runtime: true}), false);
  assert.equal(compile({revision: 'b', raw: 'changed'}), false);
  assert.equal(compile({revision: 'b', raw: 'changed'}), true);
  assert.equal(compile({revision: 'b', fullHash: 'new', raw: 'new'}), false);
  assert.equal(compile({salt: 'new-version', raw: 'new'}), false);
  assert.equal(compile({revision: 'c', raw: 'assets/js/runtime.js'}), false);
  fs.writeFileSync(path.join(dir, 'client'), 'partial');
  assert.equal(compile(), false);
});

test('partial pipeline leaves restored pages to normal postBuild even with an inlined homepage', async t => {
  const {markProcessed, optimizeStyles, inlineStyles} = await import('./reading_styles.cjs');
  const dir = temp(t);
  fs.mkdirSync(path.join(dir, 'assets/css'), {recursive: true});
  fs.mkdirSync(path.join(dir, 'doc'));
  fs.writeFileSync(path.join(dir, 'assets/css/styles.12345678.css'), '.a{color:red}');
  const input = '<head><link rel=stylesheet href=/assets/css/styles.12345678.css /></head><div class="theme-doc-markdown a"></div>';
  const home = inlineStyles(input, () => 'home');
  fs.writeFileSync(path.join(dir, 'index.html'), home);
  fs.writeFileSync(path.join(dir, 'doc/index.html'), input);
  markProcessed(dir, new Set(['/']));
  await optimizeStyles(dir, ['/', '/doc/']);
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), home);
  assert.match(fs.readFileSync(path.join(dir, 'doc/index.html'), 'utf8'), /color:red/);
  assert.ok(fs.statSync(path.join(dir, 'doc/index.html.br')).size);
});

test('page cache revalidates HTML, CSS, formulas and corrupt bytes before writing Brotli', async t => {
  const {createRequire} = await import('node:module');
  const {brotliDecompressSync} = await import('node:zlib');
  const require = createRequire(import.meta.url);
  const utils = require('@docusaurus/core/lib/ssg/ssgUtils.js');
  const api = require('@docusaurus/bundler/lib/minifyHtml.js');
  const {writeStaticFile} = utils;
  const {getHtmlMinifier} = api;
  const dir = temp(t);
  const css = path.join(dir, 'assets/css');
  fs.mkdirSync(css, {recursive: true});
  const file = path.join(css, 'styles.12345678.css');
  fs.writeFileSync(file, '.a{color:red}');
  const markup = '<head><link rel=stylesheet href=/assets/css/styles.12345678.css /></head><div class="theme-doc-markdown a"></div>';
  let calls = 0;
  t.after(() => Object.assign(utils, {writeStaticFile}));
  t.after(() => Object.assign(api, {getHtmlMinifier}));
  const run = async (content, expected, salt = 'v1') => {
    const buffer = new SharedArrayBuffer(33);
    utils.writeStaticFile = writeStaticFile;
    api.getHtmlMinifier = async () => ({minify: async html => { calls++; return {code: html, warnings: []}; }});
    renderCache.installWorker({dir, salt, slots: new Map([['/', 0]]), buffer});
    const minifier = await api.getHtmlMinifier({type: 'swc'});
    const {code} = await minifier.minify('<link rel="canonical" href="https://feei.cn/">' + content);
    await utils.writeStaticFile({pathname: '/', content: code, params: {outDir: dir, baseUrl: '/', trailingSlash: true}});
    assert.equal(new Uint8Array(buffer)[0], expected);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    assert.equal(brotliDecompressSync(fs.readFileSync(path.join(dir, 'index.html.br'))).toString(), html);
    assert.equal(Buffer.from(buffer).subarray(1).toString('hex'), digest(code));
    return html;
  };
  assert.match(await run(markup, 2), /color:red/);
  await run(markup, 1);
  assert.equal(calls, 1);
  fs.writeFileSync(file, '.a{color:blue}');
  assert.match(await run(markup, 2), /color:blue/);
  fs.writeFileSync(path.join(css, 'formulas.12345678.css'), '');
  await run(markup, 2);
  await run(markup + 'changed', 2);
  assert.equal(calls, 2);
  for (const name of fs.readdirSync(dir).filter(n => /^(html|page)-/.test(n))) fs.truncateSync(path.join(dir, name), 7);
  await run(markup + 'changed', 2);
  assert.equal(calls, 3);
  await run(markup + 'changed', 2, 'v2');
  assert.equal(calls, 4);
});

test('concurrent cache writers publish one complete generation and leave no partial files', async t => {
  const {Worker} = await import('node:worker_threads');
  const root = temp(t);
  const file = path.join(root, 'slot');
  await Promise.all(['first', 'second'].map(key => new Promise((resolve, reject) => {
    const worker = new Worker(`
      const {workerData: {file, key}} = require('node:worker_threads');
      const {save} = require('./scripts/render_cache.cjs');
      for (let i = 0; i < 10; i++) save(file, key, key.repeat(4096));
    `, {eval: true, workerData: {file, key}});
    worker.once('error', reject);
    worker.once('exit', code => code ? reject(new Error('writer failed')) : resolve());
  })));
  const values = ['first', 'second'].map(key => renderCache.read(file, key)).filter(Boolean);
  assert.equal(values.length, 1);
  assert.ok(['first', 'second'].some(key => values[0] === key.repeat(4096)));
  assert.deepEqual(fs.readdirSync(root), ['slot']);
});
