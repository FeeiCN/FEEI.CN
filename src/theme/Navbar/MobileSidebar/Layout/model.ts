import type {PropSidebarItem, PropVersionMetadata} from '@docusaurus/plugin-content-docs';
import {countArticles} from '../../../../utils/countArticles';

export type Item = {
  label: string;
  href?: string;
  icon?: string;
  children?: Item[];
  count?: number;
  badge?: string;
  date?: string;
  incident?: boolean;
  current?: boolean;
  deferred?: {entry: Entry; index?: number};
};

export type Entry = {
  label?: string;
  icon?: string;
  docId?: string;
  sidebarId?: string;
  items?: Entry[];
};

export type NavigationIndex = {sections: Record<string, Item>; latest: string};

function section(label: string, items: PropSidebarItem[], href?: string, articleLabel = label): Item {
  const children: Item[] = [];
  for (const item of items) {
    if (item.type === 'html' || (item.type === 'link' && (item.unlisted || item.href === href))) continue;
    const child: Item = item.type === 'category'
      ? section(item.label, item.items, item.linkUnlisted ? undefined : item.href,
          item.customProps?.articleLabel as string | undefined)
      : {label: item.label, href: item.href};
    if (!child.href && !child.children) continue;
    child.date = child.href?.match(/^\/(\d{4}-\d{2}-\d{2})\/?$/)?.[1];
    if (child.date) child.label = child.label.replace(/^\d{2}-\d{2}\s*·\s*/, '');
    else if (item.type === 'link' && href?.replace(/\/$/, '') === '/cyber-incidents') child.incident = true;
    else child.icon = item.customProps?.icon as string | undefined;
    child.badge = (item.customProps?.sidebar_badge as {text?: string})?.text;
    children.push(child);
  }
  if (!children.length) return {label, href};
  if (children.every(child => child.date)) {
    children.sort((a, b) => b.date!.localeCompare(a.date!));
  } else if (/^\d{4}$/.test(label) && children.every(child => child.label.endsWith('月'))) {
    const month = (item: Item) => item.children?.find(child => child.date)?.date ?? '';
    children.sort((a, b) => month(b).localeCompare(month(a)));
  }
  if (href) children.unshift({label: articleLabel, href, icon: 'book-open'});
  return {label, children, count: countArticles(items)};
}

export function buildSection(version: PropVersionMetadata, entry: Entry, navigation?: NavigationIndex): Item | undefined {
  const {label, icon} = entry;
  if (!label) return;
  if (entry.items) {
    const children = entry.items.flatMap(child => buildSection(version, child, navigation) ?? []);
    const count = children.reduce((total, child) => total + (child.count ?? 1), 0);
    return {label, icon, children, count};
  }
  const key = entry.sidebarId ?? entry.docId;
  const summary = key && navigation?.sections[key];
  const id = entry.sidebarId ?? (entry.docId && version.docs[entry.docId]?.sidebar);
  const items = id && version.docsSidebars[id];
  if (!items) return summary || undefined;
  const first = items[0];
  const intro = first?.type === 'link' && !first.unlisted &&
    (first.label === label || id === 'aboutMeSidebar' || first.docId === entry.docId && entry.docId);
  return {...section(intro ? first.label : label, intro ? items.slice(1) : items,
    intro ? first.href : undefined), icon};
}

// At build time retain just the two levels visible in the mobile main menu.
export function navigationIndex(version: PropVersionMetadata, entries: Entry[]) {
  const sections: Record<string, Item> = {};
  function collect(entry: Entry, nested: boolean) {
    if (entry.items) return entry.items.forEach(item => collect(item, true));
    const key = entry.sidebarId ?? entry.docId;
    const sidebarId = entry.sidebarId ?? (entry.docId && version.docs[entry.docId]?.sidebar);
    const item = buildSection(version, entry);
    if (!item || !key || !sidebarId) return;
    const source = {sidebarId, label: entry.label, icon: entry.icon, docId: entry.docId};
    function defer(child: Item, index?: number) {
      const {children, ...row} = child;
      return children ? {...row, deferred: {entry: source, index}} : row;
    }
    sections[key] = nested ? defer(item) : {...item, children: item.children?.map(defer)};
  }
  entries.forEach(entry => collect(entry, false));
  return sections;
}

export function menu(version: PropVersionMetadata, entries: Entry[], pathname: string, navigation?: NavigationIndex) {
  const build = (entry: Entry) => buildSection(version, entry, navigation) ?? [];
  const root: Item = {label: '主菜单', children: entries.flatMap(build)};
  function locate(item: Item): Item[] | undefined {
    if (item.href?.replace(/\/$/, '') === pathname) return [];
    for (const child of item.children ?? []) {
      const path = locate(child);
      if (path) return [item, ...path];
    }
    return undefined;
  }
  let path = locate(root);
  if (!path) {
    for (const [sidebarId, label] of [['lifeFoundationsSidebar', '万事可成'], ['lifeProgressSidebar', '三省吾身']]) {
      const extra = buildSection(version, {sidebarId, label});
      if (extra && locate(extra)) {
        root.children!.push(extra);
        path = locate(root);
        break;
      }
    }
  }
  path?.forEach(item => {item.current = true;});
  // The first level is already expanded in the root list.
  return [root, ...(path?.slice(2) ?? [])];
}

export function shortcutIndex(root: Item) {
  const articles = new Map<string, Item>();
  let latest = '';
  function visit(item: Item) {
    if (item.date && item.date > latest) latest = item.date;
    const key = item.href?.replace(/\/$/, '');
    if (key) {
      const year = key.match(/^\/annual-review\/(\d{4})\/\d{2}$/)?.[1];
      const label = item.date ? `${item.date} · ${item.label}` : year ? `${year}年${item.label}` : item.label;
      articles.set(key, {label, href: item.href});
    }
    item.children?.forEach(visit);
  }
  visit(root);
  return {latest: latest && '/' + latest, articles};
}
