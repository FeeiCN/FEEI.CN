import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import createJiti from 'jiti';

const {buildUpdates} = createJiti(import.meta.url)('../plugins/updates.ts');

test('公开文章按提交归类，摘要和来源仅保留仍在线的新增内容', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'updates-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', args, {cwd});
  git('init', '-q');
  const commit = message => {
    git('add', '.');
    git('-c', 'user.name=test', '-c', 'user.email=test@example.org', 'commit', '-qm', message);
  };
  const root = 'docs/01-网络安全/';
  mkdirSync(join(cwd, root), {recursive: true});
  const file = name => join(cwd, root, name + '.md');
  const meta = '---\nslug: /test\ntitle: 示例\n---\n';
  const paragraph = '这段新增加的内容会在页面上继续公开展示。';
  writeFileSync(file('live'), meta + '<!-- 内部备注 -->\n已撤回的段落以及[旧资料](https://old.example.org/)\n' +
    paragraph + ' [资料](https://example.org/)\n');
  writeFileSync(file('hidden'), '---\nunlisted: true\nslug: /hidden\n---\n');
  writeFileSync(file('removed'), meta.replace('/test', '/removed'));
  commit('新增资料\n\nSecurity-Run: 1234');
  writeFileSync(file('live'), meta + paragraph + ' [资料](https://example.org/)\n');
  unlinkSync(file('removed'));
  unlinkSync(file('hidden'));
  commit('纠正来源');
  const rows = buildUpdates(cwd, [{source: '@site/' + root + 'live.md', title: '示例', permalink: '/test'}]);
  assert.deepEqual(rows.map(row => row.kind).sort(), ['删除', '新增', '纠错'].sort());
  assert.equal(rows.find(row => row.kind === '删除').to, undefined);
  const added = rows.find(row => row.kind === '新增');
  assert.equal(added.task, '安全研究');
  assert.equal(added.run, '1234');
  assert.equal(added.added, 7);
  assert.ok(added.excerpt.startsWith(paragraph));
  assert.deepEqual(added.sources, [['https://example.org/', '资料']]);
  assert.doesNotMatch(JSON.stringify(rows), /内部备注|撤回|old\.example|hidden/);
});

test('研究报告显示正文标题，浅克隆不把历史边界误判为新文章', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'reports-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const path = 'docs/05-吴飞飞/01-关于/关于FEEI.CN/研究记录';
  const source = path + '/report.md';
  const docs = [{source: '@site/' + source, title: '个人研究', permalink: '/report'}];
  mkdirSync(join(cwd, path), {recursive: true});
  writeFileSync(join(cwd, source), '---\nslug: /report\n---\n## 本次研究的实际结论\n');
  const git = (...args) => execFileSync('git', args, {cwd});
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=test', '-c', 'user.email=test@example.org', 'commit', '-qm', '更新个人研究\n\nResearch-Run: 2345');
  const [row] = buildUpdates(cwd, docs);
  assert.equal(row.title, '本次研究的实际结论');
  assert.equal(row.domain, '研究记录');
  assert.equal(row.task, '个人研究');
  assert.equal(row.run, '2345');
  const clone = join(cwd, 'shallow');
  git('clone', '-q', '--depth=1', 'file://' + cwd, clone);
  assert.deepEqual(buildUpdates(clone, docs), []);
});
