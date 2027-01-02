import {execFileSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import adapter from './incremental_ssg.cjs';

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
