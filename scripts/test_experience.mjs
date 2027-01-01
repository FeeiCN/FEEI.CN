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
