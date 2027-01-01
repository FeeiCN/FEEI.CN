export type SearchTitle = {u: string; t: string; section?: string; kind?: '专题' | '站点规则'};

export function pageKey(url: string) {
  return url.replace(/\/$/, '') || '/';
}

export function normalizeTitle(text: string) {
  return text.toLowerCase().replace(/人工智能/g, 'ai').replace(/\s+/g, '');
}

export function titleSearch(query: string) {
  const phrase = normalizeTitle(query);
  const words = query.trim().split(/\s+/).map(normalizeTitle);
  const exact = (title: string) => normalizeTitle(title) === phrase;
  function score(doc: SearchTitle) {
    const title = normalizeTitle(doc.t);
    if (title === phrase) return 10;
    if (!words.every(word => title.includes(word))) return 0;
    const match = title.startsWith(phrase) ? 3 : title.includes(phrase) ? 2 : 1;
    return match + (doc.kind === '专题' ? 3 : doc.kind === '站点规则' ? -4 : 0);
  }
  function ranked(titles: SearchTitle[]) {
    return titles.map(doc => ({doc, rank: score(doc)}))
      .filter(item => item.rank !== 0)
      .sort((a, b) => b.rank - a.rank)
      .map(item => item.doc);
  }
  return {ranked, score, words, exact};
}
