import {titleSuggestions} from '@site/src/utils/suggestTitles';
import titles from '@generated/home-records-plugin/default/titles.json';
import {pageKey, titleSearch} from '@site/src/utils/searchTitles';
export {searchHeadings} from '@site/src/utils/loadSearchIndex.mjs';

export const searchCatalog = titles;
const suggest = titleSuggestions(titles);
const articles = new Map(titles.map(doc => [pageKey(doc.u), doc]));

export function matches(query, chapters) {
  const search = titleSearch(query);
  const groups = new Map(search.ranked(titles).slice(0, 8).map(doc => [doc, []]));
  for (const chapter of chapters) {
    const {u, t, h} = chapter;
    const doc = articles.get(pageKey(u));
    if (!doc || !h?.startsWith('#') || (!groups.has(doc) && groups.size >= 8)) continue;
    const list = groups.get(doc) ?? [];
    if (list.length >= 2 || !search.score(chapter)) continue;
    list.push({label: t, url: doc.u + h, chapter: true});
    groups.set(doc, list);
  }
  if (!groups.size) {
    return suggest(query).map(doc => ({label: doc.t, url: doc.u, kind: doc.kind, section: doc.section, group: '你可能在找'}));
  }
  return [...groups].flatMap(([doc, list]) => [
    {label: doc.t, url: doc.u, kind: doc.kind, section: doc.section},
    ...list,
  ]);
}
