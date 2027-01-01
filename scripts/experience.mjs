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
const cache = 'scripts/cache/experience-index.json';
const version = 2;
const usage = '用法：npm run -s experience -- index | search <问题或关键词> [--limit 5] | outline <slug> [标题关键词] | read <slug> [章节标题或起始行]';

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

export function buildIndex(dir, refresh = false) {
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

const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function queryTerms(query) {
  const parts = query.normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]+/gu) ?? [];
  const terms = new Set();
  for (const part of parts) {
    if (part.length < 2) continue;
    terms.add(part);
    if (/^\p{Script=Han}/u.test(part)) {
      for (let i = 0; i < part.length - 1; i++) terms.add(part.slice(i, i + 2));
    }
  }
  const common = new Set(['如何', '什么', '怎么', '怎样', '是否', '帮我', '一下', '一份', '自己', '可以', '准备', '一个', '哪些', '我的', '有没有']);
  return [...terms].filter(term => !common.has(term));
}

export function search(docs, query, limit = 5) {
  const terms = queryTerms(query);
  if (!terms.length) return [];
  const text = normalize(query);
  function match(field) {
    const value = normalize(field);
    if (!value) return 0;
    const hits = terms.filter(term => value.includes(term)).length;
    if (!hits) return 0;
    if (text === value) return hits + 8;
    if (value.includes(text) || (value.length >= 2 && text.includes(value))) return hits + 4;
    return hits;
  }
  function best(fields) {
    return fields.map(field => ({field, weight: match(field)})).filter(r => r.weight > 0)
      .sort((a, b) => b.weight - a.weight)[0];
  }
  return docs.map(doc => {
    const scenario = best(doc.scenarios);
    const question = best(doc.questions);
    const heading = best(doc.sections.map(h => h.title));
    const score = 6 * (scenario?.weight ?? 0) + 3 * (question?.weight ?? 0) +
      4 * match(doc.title) + 2 * (heading?.weight ?? 0) + match(doc.description);
    return {score, result: {
      slug: doc.slug, title: doc.title, description: doc.description, snapshot: doc.snapshot,
      scenario: scenario?.field, question: question?.field, heading: heading?.field,
    }};
  }).filter(row => row.score > 0).sort((a, b) => b.score - a.score)
    .slice(0, limit).filter((row, _, top) => row.score >= top[0].score * 0.12).map(row => row.result);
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
  const {positionals: [action, ...args], values} = parseArgs({allowPositionals: true, options: {limit: {type: 'string'}}});
  if (action === 'index' && !args.length) {
    const docs = buildIndex(root, true);
    return {cache, documents: docs.length, sections: docs.reduce((n, doc) => n + doc.sections.length, 0)};
  }
  if (action === 'search' && args.length) {
    const limit = Number(values.limit ?? 5);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('--limit 取值为 1 到 20。');
    return search(buildIndex(root), args.join(' '), limit);
  }
  if (['outline', 'read'].includes(action) && [1, 2].includes(args.length)) {
    const docs = buildIndex(root);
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
