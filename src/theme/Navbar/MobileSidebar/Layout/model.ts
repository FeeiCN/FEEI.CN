import type {PropSidebarItem, PropVersionMetadata} from '@docusaurus/plugin-content-docs';
import registry from '@generated/registry';
import {countArticles} from '@site/src/utils/countArticles';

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
  recentLabel?: string;
};

export type Entry = {
  label?: string;
  icon?: string;
  docId?: string;
  sidebarId?: string;
  items?: Entry[];
};

export async function loadVersion() {
  // Reuse the docs route chunk, including on pages outside the docs provider.
  const route = Object.values(registry).find(([, path]) =>
    /^@generated\/docusaurus-plugin-content-docs\/default\/p\/index-[\da-f]+\.json$/.test(path));
  if (!route) throw new Error('Missing docs route');
  const data = await route[0]() as {default?: {version: PropVersionMetadata}; version?: PropVersionMetadata};
  const version = data.default?.version ?? data.version;
  if (!version) throw new Error('Missing docs version');
  return version;
}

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
  if (href) {
    const summary = /^\d{4}$/.test(label) ? '年度总结' : label.endsWith('月') ? '月度总结' : undefined;
    children.unshift({label: summary ?? articleLabel, href, icon: 'book-open', recentLabel: summary && label + summary});
  }
  const sameNameArticle = children.find(child => child.href && child.label === label);
  if (sameNameArticle) sameNameArticle.badge ??= '文章';
  return {label, children, count: countArticles(items)};
}

export function menu(version: PropVersionMetadata, entries: Entry[], pathname: string) {
  function build(entry: Entry): Item[] {
    if (!entry.label) return [];
    const {label, icon} = entry;
    if (entry.items) {
      const children = entry.items.flatMap(build);
      const count = children.reduce((total, child) => total + (child.count ?? 1), 0);
      return [{label, icon, children, count}];
    }
    const id = entry.sidebarId ?? (entry.docId && version.docs[entry.docId]?.sidebar);
    const items = id && version.docsSidebars[id];
    if (!items) return [];
    const first = items[0];
    const intro = first?.type === 'link' && !first.unlisted &&
      (first.label === label || id === 'aboutMeSidebar' || first.docId === entry.docId && entry.docId);
    return [{...section(intro ? first.label : label, intro ? items.slice(1) : items,
      intro ? first.href : undefined), icon}];
  }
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
      const [extra] = build({sidebarId, label});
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

export function shortcuts(root: Item, recent: string[]) {
  const articles = new Map<string, Item>();
  let latest = '';
  function visit(item: Item) {
    if (item.date && item.date > latest) latest = item.date;
    const key = item.href?.replace(/\/$/, '');
    if (key && recent.includes(key)) {
      const label = item.date ? `${item.date} · ${item.label}` : item.recentLabel ?? item.label;
      articles.set(key, {label, href: item.href});
    }
    item.children?.forEach(visit);
  }
  visit(root);
  return {
    latest: latest && '/' + latest,
    history: recent.flatMap(path => articles.get(path) ?? []),
  };
}
