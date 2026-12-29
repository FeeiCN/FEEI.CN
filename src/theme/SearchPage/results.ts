type SearchDocument = {u: string; t: string; h?: string; s?: string; b?: string[]};
export type Hit = {document: SearchDocument; page?: SearchDocument | false; type: number; tokens: string[]};
export type Result = {
  url: string;
  title: string;
  breadcrumb: string;
  summary: string;
  updated: number;
  chapters: Map<string, string>;
};

export function groupResults(hits: Hit[], dates: Record<string, number>, sort: string) {
  const groups = new Map<string, Result>();
  for (const {document: doc, page, type} of hits) {
    const url = doc.u.replace(/\/$/, '') || '/';
    let group = groups.get(url);
    if (!group) {
      const article = page || doc;
      group = {
        url: doc.u, title: article.t, breadcrumb: article.b?.join(' › ') ?? '',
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
