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
    commit('theme.ts');
    assert.equal(adapter.previousState(stateFile, head, 'same'), null);
  } finally {
    process.chdir(cwd);
  }
});
