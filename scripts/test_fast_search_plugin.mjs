import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import createJiti from 'jiti';

const siteDir = path.resolve(import.meta.dirname, '..');
const jiti = createJiti(import.meta.url);
const pluginModule = jiti(path.join(siteDir, 'plugins/fastSearchPlugin.ts'));

function validate(schema, options) {
  const result = schema.validate(options);
  assert.ifError(result.error);
  return result.value;
}

test('search wrapper restores upstream defaults and generates usable client limits', () => {
  const options = pluginModule.validateOptions({
    options: {docsRouteBasePath: '/', indexBlog: false, indexPages: false, hashed: true, language: ['zh']},
    validate,
  });
  assert.equal(options.searchResultLimits, 8);
  assert.equal(options.searchResultContextMaxLength, 50);
  assert.equal(options.fuzzyMatchingDistance, 1);
  assert.equal(options.indexDocs, true);
  assert.equal(options.indexBlog, false);
  assert.deepEqual(options.language, ['zh']);

  const generatedFilesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feei-search-test-'));
  try {
    const plugin = pluginModule.default({
      siteDir,
      generatedFilesDir,
      siteConfig: {themeConfig: {navbar: {items: [{type: 'search', position: 'right'}]}}},
    }, options);
    assert.equal(plugin.name, 'fast-local-search');
    assert.equal(plugin.postBuild, undefined);
    const constants = fs.readFileSync(path.join(generatedFilesDir,
      '@easyops-cn/docusaurus-search-local/default/generated-constants.js'), 'utf8');
    assert.match(constants, /export const searchResultLimits = 8;/);
    assert.match(constants, /export const fuzzyMatchingDistance = 1;/);
    const matches = Array.from({length: 12}, (_, index) => index);
    const results = matches.slice(0, options.searchResultLimits)
      .slice(0, options.searchResultLimits - 0);
    assert.equal(results.length, 8);
  } finally {
    fs.rmSync(generatedFilesDir, {recursive: true, force: true});
  }
});

test('search wrapper preserves explicit options and rejects invalid limits', () => {
  assert.equal(pluginModule.validateOptions({options: {searchResultLimits: 12}, validate}).searchResultLimits, 12);
  assert.throws(() => pluginModule.validateOptions({options: {searchResultLimits: 'invalid'}, validate}));
});

test('group matches by article and keep each chapter once, including content-only hits', () => {
  const {groupResults} = jiti(path.join(siteDir, 'src/theme/SearchPage/results.ts'));
  const page = {u: '/a/', t: '文章', b: ['栏目']};
  const hits = [
    {type: 1, page, document: {u: '/a', t: '章节', h: '#one'}},
    {type: 4, page, document: {u: '/a/', t: '正文', s: '章节', h: '#one'}},
    {type: 4, page, document: {u: '/a/', t: '第二段', s: '补充', h: '#two'}},
    {type: 0, page: false, document: {u: '/b', t: '未注明时间'}},
    {type: 0, document: {u: '/c', t: '另一篇'}},
  ];
  const dates = {'/a/': 20, '/c': 10};
  const grouped = groupResults(hits, dates, 'relevance');
  assert.deepEqual(grouped.map(item => item.title), ['文章', '未注明时间', '另一篇']);
  assert.equal(grouped[0].summary, '正文');
  assert.deepEqual([...grouped[0].chapters], [['#one', '章节'], ['#two', '补充']]);
  assert.deepEqual(groupResults(hits, dates, 'newest').map(item => item.updated), [20, 10, 0]);
  assert.deepEqual(groupResults(hits, dates, 'oldest').map(item => item.updated), [10, 20, 0]);
});

test('quick and full search prioritize the same guide and keep explicit rule searches', () => {
  const {titleSearch, pageKey} = jiti(path.join(siteDir, 'src/utils/searchTitles.ts'));
  const {titleHits, groupResults} = jiti(path.join(siteDir, 'src/theme/SearchPage/results.ts'));
  const rule = {t: 'AI 安全前沿研究', u: '/rule/', kind: '站点规则'};
  const article = {t: 'AI 安全面试题目', u: '/interview/'};
  const topic = {t: '人工智能安全', u: '/ai-security/', kind: '专题'};
  const titles = [rule, article, topic];
  const catalog = new Map(titles.map(doc => [pageKey(doc.u), doc]));
  const full = [
    {type: 0, document: rule},
    {type: 0, document: article},
    {type: 4, page: topic, document: {u: '/ai-security', t: '正文摘要', h: '#guide', s: '导读'}},
  ];
  for (const query of ['AI 安全', 'ai安全', '人工智能安全']) {
    assert.deepEqual(titleSearch(query).ranked(titles), [topic, article, rule]);
    const results = groupResults(titleHits(titles, query, 10, full), {}, 'relevance', catalog);
    assert.deepEqual(results.map(result => result.title), titles.slice().reverse().map(doc => doc.t));
    assert.equal(results[0].summary, '正文摘要');
    assert.equal(results[0].kind, '专题');
    assert.deepEqual([...results[0].chapters], [['#guide', '导读']]);
    assert.equal(titleHits(titles, query, 1, full.slice(0, 2))[0].document.u, topic.u);
  }
  assert.equal(titleSearch(rule.t).ranked(titles)[0], rule);
  assert.equal(full[0].document, rule);
});

test('homepage description hits have a clickable title even with an older index', () => {
  const {groupResults} = jiti(path.join(siteDir, 'src/theme/SearchPage/results.ts'));
  const hits = [{type: 2, document: {u: '/', t: '网站简介'}, page: {t: '', u: '/'}}];
  const [home] = groupResults(hits, {}, 'relevance');
  assert.equal(home.url, '/');
  assert.equal(home.title, '吴飞飞 · FEEI.CN 首页');
  assert.equal(home.summary, '网站简介');
});
