import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, renameSync, writeFileSync} from 'node:fs';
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

type HistoryEntry = {digest: string; data: string | null};
type HistoryCache = {head: string; entries: Record<string, HistoryEntry>};

function previousEntries(file: string, git: (...args: string[]) => string, head: string) {
  try {
    const state: HistoryCache = JSON.parse(readFileSync(file, 'utf8'));
    if (!/^[a-f0-9]{40}$/.test(state.head) || !state.entries) return;
    if (state.head !== head) {
      git('merge-base', '--is-ancestor', state.head, head);
      const range = state.head + '..' + head;
      // A revert can restore identical bytes but still change the last eight revisions.
      if (git('rev-list', '--merges', '-1', range)) return;
      const changed = git('log', '--no-renames', '--name-only', '--format=', '-z', range, '--', 'docs');
      for (const name of changed.split('\0')) delete state.entries['@site/' + name];
    }
    return state;
  } catch {
    return;
  }
}

export function articleHistories(siteDir: string, sources: string[], stateFile?: string) {
  const file = stateFile && stateFile + '.article-history-v1';
  const git = (...args: string[]) => execFileSync('git', args, {cwd: siteDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
  let head = '';
  let previous: HistoryCache | undefined;
  if (file && sources.length) {
    try {
      if (git('rev-parse', '--is-shallow-repository').trim() === 'false') {
        head = git('rev-parse', 'HEAD').trim();
        previous = previousEntries(file, git, head);
      }
    } catch {
      // Source archives may have no Git metadata.
    }
  }
  const entries: Record<string, HistoryEntry> = {};
  let hits = 0;
  for (const source of sources) {
    try {
      const content = head && readFileSync(join(siteDir, source.replace(/^@site\//, '')));
      const digest = (data: string | null) => createHash('sha256').update(content).update('\0').update(data ?? '').digest('hex');
      const old = previous?.entries[source];
      if (old && (old.data === null || typeof old.data === 'string') && old.digest === digest(old.data)) {
        entries[source] = old;
        hits++;
      } else {
        const data = JSON.stringify(articleHistory(siteDir, source)) ?? null;
        entries[source] = {data, digest: head ? digest(data) : ''};
      }
    } catch {
      // A failed query must not become a cached negative result.
    }
  }
  if (file && head) {
    console.log(`[article-history] reuse=${hits} total=${sources.length}`);
    if (hits !== sources.length || previous?.head !== head || Object.keys(previous.entries).length !== sources.length) {
      const temp = file + '.' + process.pid;
      try {
        writeFileSync(temp, JSON.stringify({head, entries}), {mode: 0o600});
        renameSync(temp, file);
      } catch {
        console.warn('[article-history] Cannot persist cache');
      }
    }
  }
  return entries;
}
