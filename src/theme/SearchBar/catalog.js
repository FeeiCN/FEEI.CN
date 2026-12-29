import titles from '@generated/home-records-plugin/default/titles.json';
export {searchHeadings} from '@site/src/utils/loadSearchIndex.mjs';

const articles = new Map(titles.map(doc => [doc.u, doc]));

export function matches(query, chapters) {
  const words = query.toLowerCase().split(/\s+/);
  const match = text => words.every(word => text.toLowerCase().includes(word));
  const groups = new Map();
  for (const doc of titles) {
    if (match(doc.t)) groups.set(doc.u, []);
    if (groups.size === 8) break;
  }
  for (const chapter of chapters) {
    const {u, t, h} = chapter;
    if (!articles.has(u) || !h?.startsWith('#')) continue;
    const relevant = match(t);
    if (!groups.has(u) && relevant && groups.size < 8) groups.set(u, []);
    const list = groups.get(u);
    if (list && (relevant || list.length < 2)) list.push({label: t, url: u + h, relevant, chapter: true});
  }
  return [...groups].flatMap(([url, list]) => [
    {label: articles.get(url).t, url},
    ...list.sort((a, b) => Number(b.relevant) - Number(a.relevant)).slice(0, 2),
  ]);
}
