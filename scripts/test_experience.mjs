import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {buildIndex, outline, readSection, search} from './experience.mjs';

const work = 'docs/02-人生系统/02-事业有成/';
const security = 'docs/01-网络安全/';
const cache = 'scripts/cache/experience-index.json';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feei-experience-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  function write(file, text) {
    const absolute = path.join(dir, file);
    fs.mkdirSync(path.dirname(absolute), {recursive: true});
    fs.writeFileSync(absolute, text);
    return absolute;
  }
  return {dir, write};
}

test('场景与问题优先，检索和目录不返回正文，原文按标题层级读取', t => {
  const {dir, write} = fixture(t);
  const source = [
    '---', 'slug: /talk', 'description: >-', '  核实贡献，', '  明确请求。', 'scenarios: [做 PPT, 述职]',
    'questions:', '  - 怎样向主管汇报投入', '---', '# **汇报**技巧', '导语内容', '## [对比](./结果.mdx) <!-- #compare -->',
    '仅在选定章节出现的例子', '~~~md', '## 代码里的标题', '[链接](/not-found)', '~~~',
    '### 口径', '分母', '## 结尾', '最后一段 [结果](/outcome#slug)', '### 口径', '新口径',
  ].join('\r\n');
  write(work + '汇报.md', source);
  write(work + '结果.mdx', '---\nslug: /outcome\ntitle: 成果\n---\n## 核对结果 {/* #outcome */}\n做 PPT');
  write(security + '方法.md', '---\nslug: /methods\ndescription: 做 PPT 的另一种方法\n---\n# 方法');
  const docs = buildIndex(dir);
  const hits = search(docs, '做ｐｐｔ', 1);
  assert.deepEqual(hits.map(hit => hit.slug), ['/talk']);
  assert.equal(hits[0].title, '汇报技巧');
  assert.equal(hits[0].description, '核实贡献， 明确请求。');
  assert.equal(search(docs, '向主管汇报投入')[0].question, '怎样向主管汇报投入');
  assert.equal(search(docs, '核对结果')[0].heading, '核对结果');
  assert.deepEqual(search(docs, '未知词语'), []);
  const doc = docs.find(d => d.slug === '/talk');
  const info = outline(docs, doc);
  assert.deepEqual(info.related, [{title: '成果', slug: '/outcome'}]);
  assert.deepEqual(info.sections.map(s => s.title), ['对比', '口径', '结尾', '口径']);
  assert.equal(outline(docs, doc, '口径').totalSections, 2);
  assert.equal(info.sections[0].line, 12);
  assert.equal(info.sections[0].end, 19);
  assert.doesNotMatch(JSON.stringify([hits, info, docs]), /仅在选定章节|代码里的标题|not-found/);
  assert.match(readSection(dir, doc).text, /导语内容/);
  const part = readSection(dir, doc, '对比');
  assert.match(part.text, /仅在选定章节/);
  assert.match(part.text, /分母/);
  assert.doesNotMatch(part.text, /最后一段|导语内容/);
  assert.throws(() => readSection(dir, doc, '口径'), /重名/);
  assert.equal(readSection(dir, doc, '18').text, '### 口径\n分母');
  assert.throws(() => readSection(dir, doc, '200'), /不匹配/);
});

test('口语里的数量不触发个人信息，英文缩写按完整单词匹配', t => {
  const {dir, write} = fixture(t);
  write(work + '预防.md', '---\nslug: /prevention\nquestions: [救火和预防算谁的贡献]\n---\n# 团队分工');
  write(security + '个人.md', '---\nslug: /privacy\n---\n# 个人信息保护\n## 个人邮箱 Mail');
  const docs = buildIndex(dir);
  const slugs = q => search(docs, q).map(d => d.slug);
  assert.deepEqual(slugs('一个人救火，另一个人做预防'), ['/prevention']);
  assert.deepEqual(slugs('个人信息'), ['/privacy']);
  assert.deepEqual(slugs('ＡＩ'), []);
  assert.deepEqual(slugs('请问能不能帮我一下'), []);
});

test('同一个词反复出现，不能压过同时命中多个关键条件的经验', t => {
  const {dir, write} = fixture(t);
  write(work + '反复.md', '---\nslug: /repeat\nscenarios: [项目]\nquestions: [项目怎么做]\n---\n# 项目\n## 项目');
  write(work + '取舍.md', '---\nslug: /choice\nquestions: [项目何时止损]\n---\n# 取舍');
  assert.equal(search(buildIndex(dir), '这个项目要不要止损')[0].slug, '/choice');
});

test('只索引指定专题，跳过日记、非公开材料、片段与软链接', t => {
  const {dir, write} = fixture(t);
  const hidden = '---\nslug: /hidden\ntitle: 不应索引\n---\n';
  for (const key of ['draft', 'unlisted', 'noindex']) {
    write(work + key + '.md', hidden.replace('title:', key + ': true\ntitle:'));
  }
  write(work + 'daily.md', hidden.replace('/hidden', '/2026-12-31'));
  for (const name of ['docs/05-吴飞飞/日记.md', 'static/data/test.md', work + '_片段.md', work + '.hidden/article.md']) {
    write(name, hidden);
  }
  fs.symlinkSync(path.join(dir, 'docs/05-吴飞飞'), path.join(dir, work, '外部'));
  fs.symlinkSync(path.join(dir, 'static/data/test.md'), path.join(dir, work, '链接.md'));
  write(work + '公开.md', '---\nslug: /open\nsidebar_badge: {text: 演讲}\n---\n# 分享\n' + '正文'.repeat(3000));
  const docs = buildIndex(dir);
  assert.equal(docs.length, 1);
  assert.equal(search(docs, '分享')[0].snapshot, true);
  assert.equal(readSection(dir, docs[0]).truncated, true);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, cache), 'utf8'), /不应索引|正文|日记|unlisted\.md/);
});

test('缓存随新增、修订、隐藏、移动和删除更新，损坏后可以重建', t => {
  const {dir, write} = fixture(t);
  const body = '---\nslug: /first\n---\n# 旧标题';
  const first = write(work + '一.md', body);
  const docs = buildIndex(dir);
  const file = path.join(dir, cache);
  const before = fs.statSync(file).ino;
  assert.deepEqual(buildIndex(dir), docs);
  assert.equal(fs.statSync(file).ino, before);
  write(work + '一.md', body.replace('旧标题', '更新的标题'));
  const second = write(security + '二.md', body.replace('/first', '/second'));
  assert.deepEqual(buildIndex(dir).map(d => d.title), ['旧标题', '更新的标题']);
  fs.writeFileSync(second, body.replace('slug:', 'draft: true\nslug:'));
  fs.renameSync(first, path.join(dir, work + '三.md'));
  assert.deepEqual(buildIndex(dir).map(d => d.file), [work + '三.md']);
  fs.writeFileSync(file, '{');
  assert.equal(buildIndex(dir).length, 1);
  fs.unlinkSync(path.join(dir, work + '三.md'));
  assert.deepEqual(buildIndex(dir), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).files, {});
  write(work + 'bad.md', body.replace('slug:', 'questions: 错误格式\nslug:'));
  assert.throws(() => buildIndex(dir), /bad.md.*questions/);
});

test('真实任务能区分角色并从不同专题找到风险分析与汇报方法', () => {
  const docs = buildIndex(path.resolve(import.meta.dirname, '..'));
  const slugs = q => search(docs, q).map(d => d.slug);
  for (const [query, slug] of [
    ['两个方案拿不定主意', '/decision-rules'], ['给员工评绩效', '/managing-people'],
    ['自己的绩效自评', '/good-performance'], ['面试官如何追问候选人的项目贡献', '/sig/judgment'],
    ['作为应聘者准备面试', '/sig/interview-tips'], ['做 PPT', '/communication-and-expression'],
    ['总结风险', '/security-effectiveness'], ['季度规划', '/set-high-goals'],
  ]) assert.equal(slugs(query)[0], slug, query);
  const combined = slugs('帮我准备一份下周向 CTO 汇报安全风险的 PPT');
  for (const slug of ['/security-effectiveness', '/communication-and-expression', '/security-organization']) {
    assert.ok(combined.includes(slug), slug);
  }
});

const scenarios = [
  ['决策', '两个方案拿不定主意', '/decision-rules'],
  ['决策', '这个项目已经做了半年，继续投还是现在停？', '/decision-making'],
  ['决策', '已经花了这么多钱，团队舍不得放弃，该不该再加预算？', '/decision-making'],
  ['绩效', '给团队成员打绩效', '/managing-people'],
  ['绩效', '一个人总在救火，另一个人把隐患提前处理了，年底怎么评？', '/truth-seeking-in-organizations'],
  ['绩效', '同事提前避免了事故，平时没什么动静，考核时怎么证明他的价值？', '/truth-seeking-in-organizations'],
  ['面试', '面试官怎么追问项目贡献', '/sig/judgment'],
  ['面试', '候选人说自己把告警降了一半，我下一句问什么？', '/sig'],
  ['面试', '应聘的人把团队的成果都写在了简历里，怎样问出他到底做了哪部分？', '/sig/judgment'],
  ['PPT', '做汇报 PPT', '/communication-and-expression'],
  ['PPT', '明天跟老板讲 AI 帮我们省了多少人，第一页该放什么？', '/communication-and-expression', '/truth-seeking-in-organizations'],
  ['PPT', '只有五分钟跟领导争取两个人，开头该说什么？', '/communication-and-expression'],
  ['风险', '安全风险汇报', '/security-effectiveness'],
  ['风险', '上月 10 条过了 8 条，本月 12 条过了 9 条，能说安全变差了吗？', '/security-effectiveness'],
  ['风险', '换了一批检查项，达标率比以前低了，能直接比较吗？', '/security-effectiveness'],
  ['规划', '制定季度工作规划', '/set-high-goals'],
  ['规划', '下季度人手只够做两件事，哪些先做，哪些往后放？', '/set-high-goals'],
  ['规划', '今年想做的事情太多，资源有限，怎么给目标排优先级？', '/set-high-goals'],
];

test('同一任务用关键词或直接描述处境，前三篇里都能找到需要的文章', t => {
  const docs = buildIndex(path.resolve(import.meta.dirname, '..'));
  const misses = [];
  let first = 0;
  for (const [task, query, ...expected] of scenarios) {
    const top = search(docs, query, 3).map(d => d.slug);
    if (top[0] === expected[0]) first++;
    if (!expected.every(slug => top.includes(slug))) misses.push({task, query, top, expected});
  }
  t.diagnostic(`首篇命中 ${first}/${scenarios.length}，前三篇命中 ${scenarios.length - misses.length}/${scenarios.length}`);
  assert.deepEqual(misses, []);
});

test('只记得处境时，能从检索结果经目录读到判断依据', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const docs = buildIndex(root);
  for (const [query, slug, heading, evidence] of [
    ['前期投入已经收不回来，后面还值不值得接着做？', '/decision-making', '比较未来代价', /退出成本/],
    ['每天打卡写日记，怎样把它们用来复盘', '/life-os', '复盘', /时间尺度/],
    ['怎么把平时记的笔记变成以后用得上的知识', '/knowledge-consolidation', '查询入口', /按问题和对象/],
    ['如何把实际询问过程中有价值的信息沉淀到相应位置', '/knowledge-consolidation', '对话里', /退出成本/],
    ['候选人说告警减半，这个数怎么核实', '/sig', '怎么用这本指南', /误报/],
    ['提前排除隐患也算贡献吗', '/truth-seeking-in-organizations', '善战者', /效果是否经过验证/],
  ]) {
    const top = search(docs, query, 3);
    const hit = top.find(d => d.slug === slug);
    assert.ok(hit, query + ' → ' + top.map(d => d.slug).join(', '));
    const doc = docs.find(d => d.slug === hit.slug);
    const [section] = outline(docs, doc, heading).sections;
    assert.ok(section, slug + ' ' + heading);
    assert.match(readSection(root, doc, String(section.line)).text, evidence);
  }
});
