import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {DocMetadata} from '@docusaurus/plugin-content-docs';

const about = 'docs/05-吴飞飞/01-关于/关于FEEI.CN/';
const roots = ['docs/01-网络安全/', 'docs/02-人生系统/', about];
type Change = {path: string; old: string; next: string; status: string; added: number; removed: number};

function changes(fields: string[]) {
  const files = new Map<string, Change>();
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i].trimStart();
    if (field.startsWith(':')) {
      const [, , old, next, status] = field.split(' ');
      const path = fields[++i];
      const target = /^[RC]/.test(status) ? fields[++i] : path;
      files.set(target, {path: target, old, next, status, added: 0, removed: 0});
    } else if (/^\d+\t/.test(field)) {
      const [added, removed, path] = field.split('\t');
      const file = files.get(path || fields[i += 2]);
      if (file) Object.assign(file, {added: Number(added), removed: Number(removed)});
    }
  }
  return [...files.values()];
}

function readBlobs(cwd: string, hashes: Set<string>) {
  const blobs = new Map<string, string>();
  const ids = [...hashes].filter(id => /^[a-f0-9]{40}$/.test(id) && !/^0+$/.test(id));
  for (let i = 0; i < ids.length; i += 100) {
    const input = ids.slice(i, i + 100).join('\n') + '\n';
    const data = execFileSync('git', ['cat-file', '--batch'], {cwd, input, maxBuffer: 64 * 1024 * 1024});
    let offset = 0;
    while (offset < data.length) {
      const end = data.indexOf(10, offset);
      const [id, type, size] = data.toString('utf8', offset, end).split(' ');
      if (type !== 'blob') throw new Error('无法读取文章版本 ' + id);
      offset = end + 1 + Number(size);
      blobs.set(id, data.toString('utf8', end + 1, offset));
      offset++;
    }
  }
  return (id: string) => blobs.get(id) ?? '';
}

function visibleLines(text: string) {
  return text.replace(/^---\r?\n[\s\S]*?\n---\r?\n/, '').replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/^\x60{3}.*?^\x60{3}[^\n]*/gms, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

export function describe(before: string, after: string, current: string) {
  const previous = new Set(visibleLines(before));
  const live = new Set(visibleLines(current));
  const fresh = visibleLines(after).filter(line => live.has(line) && !previous.has(line));
  const links = (lines: string[]) => lines.flatMap(line =>
    Array.from(line.matchAll(/\[([^\]]+)\]\(<?(https:\/\/[^\s<>()]+)>?\)/g), match => [match[2], match[1]] as const));
  const existing = new Map(links([...previous]));
  const sources = [...new Map(links(fresh))].filter(([url]) => !existing.has(url) && !/[?@]/.test(url)).slice(0, 5);
  const clean = (line: string) => line.replace(/^[-+] /, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_\x60]/g, '').trim();
  const summary = fresh.join('\n').match(/^> \*\*缘由\*\* ([^\n]{1,100})\n> \*\*发现\*\* ([^\n]{1,100})\n> \*\*提醒\*\* ([^\n]{1,100})$/m);
  const limitation = fresh.find(line => line.startsWith('**判断的限制**'));
  const paragraph = fresh.filter(line => !/^[>#<|!:[{]/.test(line)).map(clean)
    .find(line => line.length >= 16 && !line.includes('https://'));
  const heading = [...live].find(line => /^#{1,3} /.test(line));
  const brief = summary?.slice(1).map(clean);
  const caution = limitation && clean(limitation).replace(/^判断的限制\s*/, '').split(/(?<=。)/)[0];
  return {brief, caution, heading: heading && clean(heading.replace(/^#+ /, '')), sources,
    excerpt: paragraph && (paragraph.length > 150 ? paragraph.slice(0, 150) + '…' : paragraph)};
}

export function priority(kind: string, subject: string, run?: string) {
  if (kind === '新增') return 1;
  if (/表格|张表|排版|样式|字体|字号|错别字|标点|空格|格式化|死链|链接修复|修复链接|更新知识库治理/.test(subject)) return 3;
  if (run || kind === '删除' || /重大|重要|重写|重构|重订|结论|误判|关键|核心观点/.test(subject)) return 1;
  return 2;
}

export function buildUpdates(cwd: string, docs: Pick<DocMetadata, 'source' | 'title' | 'permalink'>[]) {
  const active = new Map(docs.map(doc => [doc.source.replace(/^@site\//, ''), doc]));
  const format = '%x1e%H%x09%ct%x09%(trailers:key=Security-Run,valueonly,separator=%x2C)%x09%(trailers:key=Research-Run,valueonly,separator=%x2C)%x09%s';
  const git = (...args: string[]) => execFileSync('git', args, {cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  const shallow = git('rev-parse', '--is-shallow-repository').trim() === 'true'
    ? new Set(readFileSync(git('rev-parse', '--path-format=absolute', '--git-path', 'shallow').trim(), 'utf8').split('\n'))
    : new Set<string>();
  const log = git('log', '--format=' + format, '--raw', '--numstat', '--no-abbrev', '--find-renames', '-z', '--', ...roots);
  const ids = new Set<string>();
  const commits = log.split('\x1e').slice(1).flatMap(record => {
    const [header, ...fields] = record.split('\0');
    const [sha, seconds, security, research, subject] = header.split('\t');
    if (!/^[a-f0-9]{40}$/.test(sha) || shallow.has(sha) || !subject) return [];
    const run = /^\d+$/.test(security || research) ? security || research : undefined;
    const files = changes(fields).filter(({path, status, old, next}) => {
      if (!/\.mdx?$/.test(path) || /\/[._]/.test(path) || status === 'R100') return false;
      if (path.startsWith(about) && !path.startsWith(about + '研究记录/') && (!run || status === 'D')) return false;
      if (status === 'D') ids.add(old);
      else if (!active.has(path)) return false;
      else if (run) {ids.add(old); ids.add(next);}
      return true;
    });
    return [{sha, seconds, security, subject, run, files}];
  });
  const blob = readBlobs(cwd, ids);
  const rows = [];
  for (const {sha, seconds, security, subject, run, files} of commits) {
    const date = new Date((Number(seconds) + 28800) * 1000).toISOString().slice(0, 16);
    for (const {path, status, old, next, added, removed} of files) {
      const doc = active.get(path);
      const report = path.startsWith(about + '研究记录/');
      let title = doc?.title;
      if (status === 'D') {
        const meta = blob(old).match(/^---\r?\n([\s\S]*?)\n---\r?\n/)?.[1];
        if (!meta || /(?:draft|unlisted)\s*:/i.test(meta) || !/^slug: /m.test(meta)) continue;
        title = meta.match(/^title: (.+)$/m)?.[1] || path.split('/').pop()?.replace(/\.mdx?$/, '');
      } else if (!doc) continue;
      const info = run && doc && status !== 'D'
        ? describe(blob(old), blob(next), readFileSync(join(cwd, path), 'utf8')) : undefined;
      const task = !run ? '文章编辑' : security ? '安全研究' : subject.replace(/^更新\s*/, '');
      const domain = path.startsWith(roots[0]) ? '网络安全' : path.startsWith(roots[1]) ? '人生系统' : report ? '研究记录' : '站点建设';
      const kind = status === 'A' ? '新增' : status === 'D' ? '删除' : /修复|纠正|勘误|改正|更正|修正|错别字|纠错/.test(subject) ? '纠错' : '修改';
      rows.push({sha, date, task, domain, kind, added, removed, subject, run,
        priority: priority(kind, subject, run), brief: info?.brief, caution: info?.caution,
        title: (report && info?.heading) || title, to: status === 'D' ? undefined : doc?.permalink,
        diff: createHash('sha256').update(path).digest('hex'), excerpt: info?.excerpt, sources: info?.sources});
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export type Update = ReturnType<typeof buildUpdates>[number];
