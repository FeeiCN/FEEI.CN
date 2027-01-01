import Fuse from 'fuse.js/basic';
import {normalizeTitle, type SearchTitle} from './searchTitles';

type Entry = SearchTitle & {py?: string; initials?: string};

export function titleSuggestions(titles: Entry[]) {
  let index: Fuse<{doc: Entry; title: string}> | undefined;
  return (query: string): Entry[] => {
    const term = normalizeTitle(query);
    if (term.length < 3 || term.length > 40 || !/[a-z\u3400-\u9fff]/i.test(term)) return [];
    if (/^[a-z]+$/.test(term)) {
      const hits = titles.filter(d => d.initials?.includes(term) || d.py?.includes(term));
      const score = (d: Entry) => d.initials === term || d.py === term ? 0
        : d.initials?.startsWith(term) || d.py?.startsWith(term) ? 1 : 2;
      if (hits.length) return hits.sort((a, b) => score(a) - score(b) || a.t.length - b.t.length).slice(0, 5);
    }
    index ??= new Fuse(titles.map(doc => ({doc, title: normalizeTitle(doc.t)})), {
      keys: ['title'], ignoreLocation: true, threshold: 0.26,
    });
    return index.search(term, {limit: 3}).map(hit => hit.item.doc);
  };
}
