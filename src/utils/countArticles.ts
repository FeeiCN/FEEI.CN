import type {PropSidebarItemCategory} from '@docusaurus/plugin-content-docs';

export function countArticles(items: PropSidebarItemCategory['items']): number {
  const docIds = new Set<string>();
  function visit(children: PropSidebarItemCategory['items'], categoryHref?: string) {
    for (const child of children) {
      if (child.type === 'category') {
        visit(child.items, child.href);
      } else if (
        child.type === 'link' && child.docId && !child.unlisted
        && child.href !== categoryHref
        && child.label !== '总览' && child.label !== '人工智能安全体系'
      ) {
        docIds.add(child.docId);
      }
    }
  }
  visit(items);
  return docIds.size;
}
