import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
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

test('漏搜时能分辨未索引、无匹配和排名靠后，修正后用原问法回读', t => {
  const {dir, write} = fixture(t);
  const article = questions => write(work + '度量.md',
    '---\nslug: /measure\n' + questions + '---\n# 检查范围\n## 核对分母\n对比同一批对象。');
  article('');
  write(work + '例会.md', '---\nslug: /meeting\n---\n# 红灯少了');
  write(work + '草稿.md', '---\nslug: /draft\ndraft: true\n---\n# 红灯少了');
  const docs = buildIndex(dir);
  const q = '红灯少了';
  const expect = '/measure';
  const before = search(docs, q, 1, {expect, angles: ['核对分母']});
  assert.deepEqual(before.diagnosis.attempts, [
    {source: 'original', rank: null, status: 'no-match'},
    {source: 'angle1', rank: 1, status: 'hit'},
  ]);
  assert.equal(search(docs, q, 1, {expect: '/draft'}).diagnosis.attempts[0].status, 'not-indexed');
  assert.equal(search(docs, '红灯少了，核对分母', 1, {expect}).diagnosis.attempts[0].status, 'below-limit');
  write(work + '样例.md', '---\nslug: /example\n---\n# 检查人员如何比较前后两次抽样的结果');
  const weak = search(buildIndex(dir), '检查人员如何比较前后两次抽样的结果', 3, {expect});
  assert.equal(weak.diagnosis.attempts[0].status, 'weak-match');
  assert.doesNotMatch(fs.readFileSync(path.join(dir, cache), 'utf8'), /草稿|同一批对象|红灯少了，核对分母/);
  article('questions: [红灯少了就能说明有改善吗]\n');
  const updated = buildIndex(dir);
  const after = search(updated, q, 2, {expect});
  assert.equal(after.diagnosis.rank, 2);
  const doc = updated.find(d => d.slug === after.results[1].slug);
  assert.match(readSection(dir, doc, '核对分母').text, /同一批对象/);
});

test('多个角度保留不同用途，重复输入不增加权重，诊断不影响排序', t => {
  const {dir, write} = fixture(t);
  write(work + '决策.md', '---\nslug: /choose\n---\n# 方案取舍');
  write(work + '汇报.md', '---\nslug: /report\n---\n# 汇报材料');
  write(work + '验收.md', '---\nslug: /review\n---\n# 验收标准');
  const docs = buildIndex(dir);
  const q = '方案取舍';
  const angles = ['汇报材料', '验收标准'];
  const all = search(docs, q, 3, {angles});
  assert.deepEqual(new Set(all.map(d => d.slug)), new Set(['/choose', '/report', '/review']));
  assert.deepEqual(search(docs, q, 2, {angles}), all.slice(0, 2));
  assert.deepEqual(search(docs, q, 3, {angles: [...angles, ' 汇报材料 ', q]}), all);
  const checked = search(docs, q, 3, {angles, expect: '/report'});
  assert.deepEqual(checked.results, all);
  assert.equal(checked.results[checked.diagnosis.rank - 1].slug, '/report');
  assert.deepEqual(all.find(r => r.slug === '/report').matches, [{source: 'angle1', rank: 1}]);
  assert.deepEqual(search(docs, q, 3, {angles: [q]}), search(docs, q, 3));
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

test('只读研究的索引、搜索、目录和原文都只使用 output 缓存', t => {
  const {dir, write} = fixture(t);
  const script = fs.realpathSync(write('scripts/experience.mjs', fs.readFileSync(path.join(import.meta.dirname, 'experience.mjs'))));
  fs.symlinkSync(path.resolve(import.meta.dirname, '../node_modules'), path.join(dir, 'node_modules'), 'dir');
  write(work + '复测.md', '---\nslug: /retest\n---\n# 复测方法\n## 对照实验\n比较相同条件下的结果。');
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [script, ...args, '--output-cache'], {encoding: 'utf8'}));
  assert.equal(run('index').cache, 'output/experience-index.json');
  const index = path.join(dir, 'output/experience-index.json');
  const before = fs.statSync(index).ino;
  assert.equal(run('search', '复测方法')[0].slug, '/retest');
  assert.equal(run('outline', '/retest').sections[0].title, '对照实验');
  assert.match(run('read', '/retest', '对照实验').text, /相同条件/);
  assert.equal(fs.statSync(index).ino, before);
  assert.equal(fs.existsSync(path.join(dir, cache)), false);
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
  ['决策', '厂商只肯再给两天，签了就退不了，信息还不全，拍不拍板？', '/decision-rules'],
  ['绩效', '两个人一个天天扑火，一个全年没出过事，年底的分该给谁高？', '/truth-seeking-in-organizations'],
  ['面试', '他说整个系统都是他带着做的，我怎么分辨到底有几分是他的功劳？', '/sig/judgment'],
  ['汇报', '台下只给三分钟，我想要两个编制，开口先讲哪句？', '/communication-and-expression'],
  ['风险', '红灯从五个变成三个，可这回少查了两个部门，能说有进步吗？', '/security-effectiveness'],
  ['规划', '七八件事都说自己最急，手上就三个人，先砍哪几件？', '/set-high-goals'],
];

test('同一任务用关键词或直接描述处境，前三篇里都能找到需要的文章', t => {
  const docs = buildIndex(path.resolve(import.meta.dirname, '..'));
  const misses = [];
  let first = 0;
  for (const [task, query, ...expected] of scenarios) {
    const top = search(docs, query, 3).map(d => d.slug);
    if (top[0] === expected[0]) first++;
    const missing = expected.filter(slug => !top.includes(slug));
    if (missing.length) misses.push({
      task, query, top,
      diagnoses: missing.map(expect => search(docs, query, 3, {expect}).diagnosis),
    });
  }
  t.diagnostic(`首篇命中 ${first}/${scenarios.length}，前三篇命中 ${scenarios.length - misses.length}/${scenarios.length}`);
  assert.deepEqual(misses, []);
});

test('只换说法时，助手补充任务角度后仍能找到判断依据', t => {
  const docs = buildIndex(path.resolve(import.meta.dirname, '..'));
  const cases = [
    ['再拖两天报价就没了，合同一生效就不能撤，怎么把关？', '决策 期限 可逆性 承诺', '/decision-making'],
    ['排障很显眼，把事故挡在前面的人，考评时怎么给他算功？', '绩效评价 预防 隐患 贡献', '/truth-seeking-in-organizations'],
    ['来应聘的说都是他主导的，有什么办法问出他亲手做了哪块？', '面试官 核实项目贡献', '/sig/judgment'],
    ['想让上面批一个名额，只有一页能写，该怎么开头？', '向上汇报 争取人手', '/communication-and-expression'],
    ['发现的问题数是降了，不过这次抽的样本也小了，之前的措施算奏效吗？', '安全度量 效果 分母 复测', '/security-effectiveness'],
    ['几条线全要本周交，人不够，哪些事情能往后挪？', '工作规划 人手 优先级 目标 取舍', '/set-high-goals'],
  ];
  let direct = 0;
  for (const [query, angle, expect] of cases) {
    const {diagnosis} = search(docs, query, 3, {angles: [angle], expect});
    if (diagnosis.attempts[0].status === 'hit') direct++;
    assert.ok(diagnosis.rank, query + ' → ' + JSON.stringify(diagnosis));
  }
  t.diagnostic(`补充角度前命中 ${direct}/${cases.length}，合并后命中 ${cases.length}/${cases.length}`);
});

test('复合问题用多次 --angle 同时检索评价方法和面试追问', () => {
  const result = JSON.parse(execFileSync(process.execPath, [
    path.join(import.meta.dirname, 'experience.mjs'), 'search', '他说项目都是他带着做的，怎么核实？',
    '--angle', '面试官 追问候选人 项目贡献', '--angle', '绩效校准 岗位要求 个人贡献',
    '--expect', '/managing-people', '--limit', '3',
  ], {encoding: 'utf8'}));
  assert.equal(result.diagnosis.attempts.length, 3);
  assert.ok(result.results.some(r => r.slug === '/sig/judgment'));
  assert.ok(result.diagnosis.rank);
  assert.equal(result.results[result.diagnosis.rank - 1].slug, '/managing-people');
});

test('只记得处境时，能从检索结果经目录读到判断依据', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const docs = buildIndex(root);
  for (const [query, slug, heading, evidence] of [
    ['前期投入已经收不回来，后面还值不值得接着做？', '/decision-making', '比较未来代价', /退出成本/],
    ['上次的决定没达到预期，怎么知道当初有没有选错', '/decision-rules', '后来有了结果', /难度相近/],
    ['每天打卡写日记，怎样把它们用来复盘', '/life-os', '复盘', /时间尺度/],
    ['怎么把平时记的笔记变成以后用得上的知识', '/knowledge-consolidation', '查询入口', /按问题和对象/],
    ['如何把实际询问过程中有价值的信息沉淀到相应位置', '/knowledge-consolidation', '对话里', /退出成本/],
    ['优化 LCP 和 Lighthouse 分数，做完怎么自动沉淀经验', '/knowledge-consolidation', '技术任务', /核对报告里的网址/],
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
