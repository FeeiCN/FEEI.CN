import {pageKey, titleSearch, type SearchTitle} from '../../utils/searchTitles';

type SearchDocument = SearchTitle & {h?: string; s?: string; b?: string[]};
export type Hit = {document: SearchDocument; page?: SearchDocument | false; type: number; tokens: string[]};
export type Result = {
  url: string;
  title: string;
  kind?: SearchTitle['kind'];
  breadcrumb: string;
  summary: string;
  updated: number;
  chapters: Map<string, string>;
};

export function titleHits(titles: SearchTitle[], query: string, limit: number, full?: Hit[]): Hit[] {
  const search = titleSearch(query);
  const ranked = search.ranked(titles);
  const titleHit = (document: SearchTitle) => ({document, type: 0, tokens: search.words});
  if (!full) return ranked.slice(0, limit).map(titleHit);
  const hits = full.slice();
  const found = new Set(hits.map(hit => pageKey(hit.document.u)));
  const priority = new Map<string, number>();
  for (const doc of ranked) {
    const key = pageKey(doc.u);
    priority.set(key, search.score(doc));
    if (!found.has(key) && search.exact(doc.t)) hits.push(titleHit(doc));
  }
  const rank = (hit: Hit) => priority.get(pageKey(hit.document.u)) ?? 0;
  return hits.sort((a, b) => rank(b) - rank(a)).slice(0, limit);
}

export function groupResults(hits: Hit[], dates: Record<string, number>, sort: string, catalog?: Map<string, SearchTitle>) {
  const groups = new Map<string, Result>();
  for (const {document: doc, page, type} of hits) {
    const url = pageKey(doc.u);
    let group = groups.get(url);
    if (!group) {
      const article = page || doc;
      const entry = catalog?.get(url);
      group = {
        url: entry?.u ?? doc.u, kind: entry?.kind,
        title: entry?.t || article.t?.trim() || (url === '/' ? '吴飞飞 · FEEI.CN 首页' : url),
        breadcrumb: article.b?.join(' › ') || entry?.section || '',
        summary: '', updated: dates[url] ?? dates[`${url}/`] ?? 0, chapters: new Map(),
      };
      groups.set(url, group);
    }
    if (!group.summary && (type === 2 || type === 4)) group.summary = doc.t;
    if (doc.h?.startsWith('#') && doc.h.length > 1 && !group.chapters.has(doc.h)) {
      const label = doc.s || doc.t;
      if (label !== group.title) group.chapters.set(doc.h, label);
    }
  }
  const results = Array.from(groups.values());
  if (sort === 'newest' || sort === 'oldest') {
    results.sort((a, b) => {
      if (!a.updated || !b.updated) return Number(!a.updated) - Number(!b.updated);
      return sort === 'newest' ? b.updated - a.updated : a.updated - b.updated;
    });
  }
  return results;
}
