import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import createJiti from 'jiti';
import yaml from 'js-yaml';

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

const load = createJiti(import.meta.url);
const {priority, describe} = load('../plugins/updates.ts');
const {taskList} = load('../src/utils/activity.ts');
test('区分日常维护、新增文章和重要修订', () => {
  assert.equal(priority('修改', '将十一篇文章的十三张表改成时间线'), 3);
  assert.equal(priority('修改', '补充研究', '1234'), 1);
  assert.equal(priority('新增', '表格阅读'), 1);
  assert.equal(priority('修改', '完善举例'), 2);
});
test('摘要来自审定正文，撤回的段落不能继续展示', () => {
  const text = '> **缘由** 原判断缺少边界。\n> **发现** 边界条件不同。\n> **提醒** 使用前先核对。';
  assert.deepEqual(describe('', text, text).brief, ['原判断缺少边界。', '边界条件不同。', '使用前先核对。']);
  assert.equal(describe('', text, text.split('\n')[0]).brief, undefined);
});
test('取消、跳过不会掩盖连续失败；自动重试中与已恢复分开', () => {
  const task = (...states) => taskList({workflows: {job: '测试'}, rows: states.map(status =>
    ({key: 'job', status, attempts: 1}))})[0];
  assert.equal(task('取消', '跳过', '失败', '失败', '成功').streak, 2);
  assert.equal(task('跳过', '失败').open, true);
  assert.equal(task('运行中', '失败').retry, true);
  assert.equal(task('无更新', '失败').recovered.status, '无更新');
  assert.equal(task('无更新', '无更新', '无更新').quiet, true);
});
test('矩阵任务独立归并，保留没有运行记录的计划', () => {
  const tasks = taskList({workflows: {sync: '同步'}, plans: [{key: 'sync', name: '下周任务'}],
    rows: [{key: 'sync', task: '甲、乙', status: '失败', parts: {甲: '成功', 乙: '失败'}}]});
  assert.deepEqual(tasks.map(t => t.open), [false, false, true]);
});

const {chartData} = load('../src/utils/runChart.ts');
test('运行图按北京时间分桶，排队、取消和跳过不影响成功率', () => {
  const rows = ['成功', '无更新', '失败', '排队中', '取消', '跳过'].map(status =>
    ({at: '2027-01-01T16:00:00Z', status}));
  rows.push({at: '2027-01-01T15:59:59Z', status: '失败'});
  const day = '2027-01-02';
  const generated = '2027-01-01T17:10:00Z';
  const today = chartData(rows, '今日', day, generated);
  assert.deepEqual(today.totals, [2, 1, 1, 2]);
  assert.equal(today.rate, '67%');
  assert.equal(today.bins[0].rows.length, 6);
  assert.equal(today.bins[2].future, true);
  assert.equal(chartData(rows, '近 24 小时', day, generated).total, 7);
  assert.equal(chartData(rows, '近 7 天', day, generated).bins[5].rows.length, 1);
  assert.equal(chartData([], '今日', day, generated).rate, '—');
});

test('任务趋势右侧最新，保留空位，只统计有明确结论的最近十次', () => {
  const {recentTrend} = load('../src/utils/runChart.ts');
  const few = recentTrend(['运行中', '取消', '无更新', '失败'].map(status => ({status})));
  assert.deepEqual(few.slots.slice(-4).map(r => r.status), ['失败', '无更新', '取消', '运行中']);
  assert.ok(few.slots.slice(0, 6).every(r => !r));
  assert.equal(few.passed, 1);
  assert.equal(few.decided, 2);
  const many = recentTrend(Array.from({length: 14}, (_, i) => ({status: i < 10 ? '成功' : '失败', i})));
  assert.deepEqual(many.slots.map(r => r.i), [9,8,7,6,5,4,3,2,1,0]);
  assert.equal(many.passed, 10);
  assert.equal(recentTrend([]).decided, 0);
});

test('动态同步监听 main 上其他独立工作流完成，保留定时和手动入口', () => {
  const dir = new URL('../.github/workflows/', import.meta.url);
  const read = file => yaml.load(readFileSync(new URL(file, dir), 'utf8'));
  const {on} = read('activity-feed.yml');
  const names = readdirSync(dir).filter(file => /\.ya?ml$/.test(file) && file !== 'activity-feed.yml')
    .map(read).filter(workflow => Object.keys(workflow.on).some(event => event !== 'workflow_call'))
    .map(workflow => workflow.name).sort();
  const {workflows, branches, types} = on.workflow_run;
  assert.deepEqual(workflows.sort(), names);
  assert.deepEqual(branches, ['main']);
  assert.deepEqual(types, ['completed']);
  assert.deepEqual(on.schedule, [{cron: '13,43 * * * *'}]);
  assert.ok('workflow_dispatch' in on);
});
