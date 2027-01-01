import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

function paragraphs(source: string) {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    .replace(/<!--[\s\S]*?-->/g, '').replace(/^(?:```|~~~)[\s\S]*?^(?:```|~~~).*$/gm, '')
    .split(/\r?\n/).map(line => line.replace(/^#{1,6}\s+/, '').replace(/\s*\{#.*?\}$/, '').trim())
    .filter(line => line && !/^(?:[<>{}|!]|import |export |:::|---)/.test(line))
    .map(line => line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, ''));
}

// Historical text stays at build time. Only paragraphs still present can be shown.
export function articleHistory(siteDir: string, source: string) {
  const file = source.replace(/^@site\//, '');
  const git = (args: string[], input?: string) => execFileSync('git', args, {
    cwd: siteDir, input, maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const commits = git(['log', '-8', '--format=%ct %H', '--', file]).toString().trim().split('\n');
  if (commits.length < 2) return;
  const ids = new Map<string, number>();
  const identify = (text: string) => paragraphs(text).map(line => {
    if (!ids.has(line)) ids.set(line, ids.size);
    return ids.get(line)!;
  });
  const versions = [{at: Number(commits[0].split(' ')[0]), ids: identify(readFileSync(join(siteDir, file), 'utf8'))}];
  const lines = [...ids.keys()];
  const blobs = git(['cat-file', '--batch'], commits.slice(1).map(row => row.split(' ')[1] + ':' + file + '\n').join(''));
  let start = 0;
  for (const row of commits.slice(1)) {
    const end = blobs.indexOf(10, start);
    const [, type, length] = blobs.toString('utf8', start, end).split(' ');
    if (type !== 'blob') break;
    const text = blobs.toString('utf8', end + 1, end + 1 + Number(length));
    start = end + 2 + Number(length);
    const header = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
    if (!header || /^(draft|unlisted):\s*true\b/m.test(header)) break;
    const previous = identify(text);
    if (previous.join() !== versions.at(-1)!.ids.join()) {
      versions.push({at: Number(row.split(' ')[0]), ids: previous});
    }
  }
  if (versions.length > 1) return {lines, versions};
}
