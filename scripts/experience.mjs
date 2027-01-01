import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import yaml from 'js-yaml';
import {fromMarkdown} from 'mdast-util-from-markdown';
import {toString} from 'mdast-util-to-string';

const script = fileURLToPath(import.meta.url);
const root = path.dirname(path.dirname(script));
const sources = ['docs/01-网络安全', 'docs/02-人生系统'];
const defaultCache = 'scripts/cache/experience-index.json';
const version = 2;
const usage = '用法：npm run -s experience -- [--output-cache] index | search <问题> [--angle 角度]... [--limit 5] [--expect slug] | outline <slug> [标题关键词] | read <slug> [章节标题或起始行]';

function* files(dir, relative) {
  const base = path.join(dir, relative);
  if (!fs.lstatSync(base, {throwIfNoEntry: false})?.isDirectory()) return;
  for (const item of fs.readdirSync(base, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    if (/^[._]/.test(item.name)) continue;
    const file = relative + '/' + item.name;
    if (item.isDirectory()) yield* files(dir, file);
    else if (item.isFile() && /\.mdx?$/.test(item.name)) yield file;
  }
}

function cleanHeading(node) {
  return toString(node).replace(/\s*(?:\{#[^}]+\}|<!--\s*#[^>]+-->|\{\/\*\s*#[^}]+\*\/\})\s*$/, '').trim();
}

function localLinks(tree, file) {
  const links = new Set();
  function visit(node) {
    if (node.type === 'link' || node.type === 'definition') {
      const target = node.url.split(/[?#]/)[0];
      if (target.startsWith('/') && !target.startsWith('//')) links.add(target.replace(/\/$/, ''));
      else if (/\.mdx?$/.test(target) && !target.includes(':')) {
        try {
          links.add(path.posix.join(path.posix.dirname(file), decodeURIComponent(target)));
        } catch { /* 畸形 URL 不参与关联。 */ }
      }
    }
    node.children?.forEach(visit);
  }
  visit(tree);
  return [...links];
}

function metadata(source, file) {
  const front = source.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!front) return null;
  const data = yaml.load(front[1], {schema: yaml.JSON_SCHEMA}) ?? {};
  if (data.draft || data.unlisted || data.noindex || /^\/\d{4}-\d\d-\d\d\/?$/.test(data.slug)) return null;
  for (const key of ['scenarios', 'questions']) {
    if (data[key] != null && (!Array.isArray(data[key]) || data[key].some(s => typeof s !== 'string' || !s.trim()))) {
      throw new Error(key + ' 须为非空字符串组成的列表');
    }
  }
  const offset = front[0].split('\n').length - 1;
  const tree = fromMarkdown(source.slice(front[0].length));
  const headings = tree.children.filter(node => node.type === 'heading');
  const h1 = headings.find(node => node.depth === 1);
  const title = data.title || (h1 && cleanHeading(h1)) || path.basename(file).replace(/^\d+-|\.mdx?$/g, '');
  const sections = headings.filter(h => h.depth > 1).map(h => ({
    title: cleanHeading(h), depth: h.depth, line: h.position.start.line + offset,
  }));
  const last = source.trimEnd().split('\n').length;
  const parents = [];
  for (const section of sections) {
    while (parents.length && parents.at(-1).depth >= section.depth) parents.pop().end = section.line - 1;
    section.end = last;
    parents.push(section);
  }
  return {
    title, slug: data.slug?.replace(/\/$/, '') || file, description: data.description || '',
    scenarios: data.scenarios ?? [], questions: data.questions ?? [],
    ...(data.sidebar_badge?.text === '演讲' && {snapshot: true}),
    intro: {line: offset + 1, end: sections.length ? sections[0].line - 1 : last},
    sections, links: localLinks(tree, file),
  };
}

export function buildIndex(dir, refresh = false, cache = defaultCache) {
  const target = path.join(dir, cache);
  let previous;
  if (!refresh) {
    try {
      const stored = JSON.parse(fs.readFileSync(target, 'utf8'));
      if (stored?.version === version) previous = stored.files;
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
  }
  const entries = {};
  const docs = [];
  let changed = !previous;
  for (const folder of sources) {
    for (const file of files(dir, folder)) {
      const full = path.join(dir, file);
      const {size, mtimeNs, ctimeNs} = fs.statSync(full, {bigint: true});
      const stamp = [size, mtimeNs, ctimeNs].join('.');
      let entry = previous?.[file];
      if (entry?.stamp !== stamp) {
        try {
          entry = {stamp, doc: metadata(fs.readFileSync(full, 'utf8'), file)};
        } catch (error) {
          throw new Error(file + '：' + (error.reason || error.message));
        }
        if (entry.doc) changed = true;
      }
      if (!entry.doc) continue;
      entries[file] = entry;
      docs.push({...entry.doc, file});
    }
  }
  if (changed || Object.keys(previous).length !== docs.length) {
    fs.mkdirSync(path.dirname(target), {recursive: true});
    const temp = target + '.' + process.pid + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({version, files: entries}));
    fs.renameSync(temp, target);
  }
  return docs;
}

const fold = text => text.normalize('NFKC').toLowerCase();
const normalize = text => fold(text).replace(/[^\p{L}\p{N}]/gu, '');
const segmenter = new Intl.Segmenter('zh-CN', {granularity: 'word'});
const stopWords = new Set(`如何 什么 怎么 怎样 是否 帮我 一下 一份 自己 可以 准备 一个 哪些 我的 有没有
  这个 这些 已经 还是 现在 我们 哪个 从哪 第一次 怎么办 请问 做了 还有 哪里 能不能 多少 为什么 做的 觉得 很多 没有 不知道`.split(/\s+/));

function queryTerms(query) {
  const terms = new Map();
  // “一个人”“几个人”不表示个人信息或个人贡献。
  const text = fold(query).replace(/[一二三四五六七八九十两几每\d]+个人/g, ' ');
  let previous = '';
  for (const {segment, isWordLike} of segmenter.segment(text)) {
    if (!isWordLike || stopWords.has(segment) || /^\d{1,3}$/.test(segment)) {
      previous = '';
      continue;
    }
    if (segment.length > 1) terms.set(segment, 1);
    // 保留分词器拆开的短词（如“转正”），不跨标点或停用词拼接。
    if (previous && (segment.length === 1 || previous.length === 1)) {
      const pair = previous.at(-1) + segment[0];
      if (/^\p{Script=Han}{2}$/u.test(pair) && !stopWords.has(pair) && !terms.has(pair)) {
        terms.set(pair, previous.length === 1 && segment.length === 1 ? 0.8 : 0.4);
      }
    }
    previous = segment;
  }
  return terms;
}

function rank(docs, query) {
  const terms = queryTerms(query);
  if (!terms.size) return [];
  const text = normalize(query);
  const frequency = new Map();
  const candidates = [];
  for (const doc of docs) {
    const fields = [];
    const seen = new Set();
    function collect(key, field, weight) {
      const value = fold(field);
      const hits = [];
      for (const term of terms.keys()) {
        if (!value.includes(term)) continue;
        if (/^[a-z0-9]+$/.test(term) && !value.match(/[a-z0-9]+/g)?.includes(term)) continue;
        hits.push(term);
        seen.add(term);
      }
      if (hits.length) fields.push({key, field, weight, hits});
    }
    collect('title', doc.title, 1.6);
    collect('description', doc.description, 1);
    doc.scenarios.forEach(s => collect('scenario', s, 2));
    doc.questions.forEach(q => collect('question', q, 1.5));
    doc.sections.forEach(s => collect('heading', s.title, 1.2));
    for (const term of seen) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    if (fields.length) candidates.push({doc, fields});
  }
  // 低频词更能区分文章。同一词在多个字段反复出现，只取最强的一次。
  for (const [term, n] of frequency) {
    terms.set(term, terms.get(term) * (1 + Math.log((docs.length + 1) / (n + 1))));
  }
  return candidates.map(({doc, fields}) => {
    const best = {};
    const weights = new Map();
    let bonus = 0;
    for (const {key, field, weight, hits} of fields) {
      const value = normalize(field);
      const phrase = value === text ? 12 : value.includes(text) ? 5 : 0;
      bonus = Math.max(bonus, phrase * weight);
      let score = phrase;
      for (const term of hits) {
        score += terms.get(term);
        weights.set(term, Math.max(weights.get(term) ?? 0, terms.get(term) * weight));
      }
      if (!best[key] || best[key].score < score) best[key] = {field, score};
    }
    const score = [...weights.values()].reduce((sum, n) => sum + n, bonus);
    return {doc, score, result: {
      slug: doc.slug, title: doc.title, description: doc.description, snapshot: doc.snapshot,
      scenario: best.scenario?.field, question: best.question?.field, heading: best.heading?.field,
    }};
  }).sort((a, b) => b.score - a.score);
}

function diagnose(rows, target, threshold, limit) {
  if (!target) return {rank: null, status: 'not-indexed'};
  const index = rows.findIndex(row => row.doc === target);
  if (index < 0) return {rank: null, status: 'no-match'};
  const status = rows[index].score < threshold ? 'weak-match' : index >= limit ? 'below-limit' : 'hit';
  return {rank: index + 1, status};
}

export function search(docs, query, limit = 5, {angles = [], expect} = {}) {
  const queries = new Map();
  for (const [i, input] of [query, ...angles].entries()) {
    const question = fold(input).trim().replace(/\s+/g, ' ');
    if (!queries.has(question)) queries.set(question, i === 0 ? 'original' : 'angle' + i);
  }
  const targets = expect === undefined ? [] : docs.filter(d => d.slug === expect || d.file === expect);
  if (targets.length > 1) throw new Error('预期文章不唯一，请用文件路径指定。');
  const [target] = targets;
  const attempts = [];
  const combined = new Map();
  for (const [question, source] of queries) {
    const rows = rank(docs, question);
    const threshold = (rows[0]?.score ?? 0) * 0.12;
    if (expect !== undefined) attempts.push({source, ...diagnose(rows, target, threshold, limit)});
    for (const [index, {doc, score, result}] of rows.entries()) {
      if (score < threshold) break;
      const entry = combined.get(doc) ?? {best: Infinity, support: 0, matches: []};
      if (index < entry.best || (index === entry.best && entry.source === 'original')) {
        entry.best = index;
        entry.source = source;
        entry.result = result;
      }
      entry.support += 1 / (index + 1);
      entry.matches.push({source, rank: index + 1});
      combined.set(doc, entry);
    }
  }
  // 各路分数不可直接比较。先保留各路首选，同名次比较各路排名的倒数和，再优先明确的检索角度。
  const top = [...combined.values()].sort((a, b) => a.best - b.best || b.support - a.support ||
    Number(a.source === 'original') - Number(b.source === 'original')).slice(0, limit);
  const results = top.map(({result, matches}) => queries.size > 1 ? {...result, matches} : result);
  if (expect === undefined) return results;
  const position = top.indexOf(combined.get(target));
  return {results, diagnosis: {expect, rank: position < 0 ? null : position + 1, attempts}};
}

export function outline(docs, doc, filter = '') {
  const {links, sections, ...content} = doc;
  const selected = filter ? sections.filter(s => normalize(s.title).includes(normalize(filter))) : sections;
  const targets = new Set(links);
  const related = docs.filter(d => d !== doc && (targets.has(d.slug) || targets.has(d.file)))
    .map(({slug, title}) => ({slug, title}));
  return {...content, sections: selected.slice(0, 30), totalSections: selected.length, related: related.slice(0, 12)};
}

export function readSection(dir, doc, key) {
  const matches = key === undefined ? [doc.intro] :
    doc.sections.filter(s => /^\d+$/.test(key) ? s.line === Number(key) : s.title === key);
  if (matches.length !== 1) throw new Error('章节不匹配或重名，请用 outline 确认章节起始行。');
  const [section] = matches;
  const lines = fs.readFileSync(path.join(dir, doc.file), 'utf8').split(/\r?\n/);
  const body = lines.slice(section.line - 1, section.end).join('\n').trim();
  return {file: doc.file, slug: doc.slug, snapshot: doc.snapshot, ...section,
    text: body.slice(0, 4000), truncated: body.length > 4000};
}

function main() {
  const {positionals: [action, ...args], values} = parseArgs({allowPositionals: true, options: {
    'output-cache': {type: 'boolean'}, limit: {type: 'string'}, angle: {type: 'string', multiple: true}, expect: {type: 'string'},
  }});
  const cache = values['output-cache'] ? 'output/experience-index.json' : defaultCache;
  if (action !== 'search' && (values.angle || values.expect !== undefined)) throw new Error(usage);
  if (action === 'index' && !args.length) {
    const docs = buildIndex(root, true, cache);
    return {cache, documents: docs.length, sections: docs.reduce((n, doc) => n + doc.sections.length, 0)};
  }
  if (action === 'search' && args.length) {
    const limit = Number(values.limit ?? 5);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('--limit 取值为 1 到 20。');
    if (values.angle?.some(s => !s.trim()) || values.expect?.trim() === '') throw new Error(usage);
    return search(buildIndex(root, false, cache), args.join(' '), limit, {angles: values.angle, expect: values.expect});
  }
  if (['outline', 'read'].includes(action) && [1, 2].includes(args.length)) {
    const docs = buildIndex(root, false, cache);
    const matches = docs.filter(doc => doc.slug === args[0] || doc.file === args[0]);
    if (matches.length !== 1) throw new Error('未找到唯一文章，请用 search 确认 slug 或指定索引中的文件路径。');
    return action === 'outline' ? outline(docs, matches[0], args[1]) : readSection(root, matches[0], args[1]);
  }
  throw new Error(usage);
}

if (process.argv[1] && path.resolve(process.argv[1]) === script) {
  try {
    console.log(JSON.stringify(main(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
