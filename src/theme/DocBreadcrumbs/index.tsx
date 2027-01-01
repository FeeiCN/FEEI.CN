import React, {useEffect, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ThemeClassNames} from '@docusaurus/theme-common';
import {findFirstSidebarItemLink, useDoc, useDocsSidebar, useSidebarBreadcrumbs} from '@docusaurus/plugin-content-docs/client';
import {useThemeConfig, useWindowSize} from '@docusaurus/theme-common';
import {useHomePageRoute} from '@docusaurus/theme-common/internal';
import Link from '@docusaurus/Link';
import HomeBreadcrumbItem from '@theme/DocBreadcrumbs/Items/Home';
import DocBreadcrumbsStructuredData from '@theme/DocBreadcrumbs/StructuredData';
import ArticleTools, {type Tool} from '@site/src/components/ArticleTools';
import {lastVisit} from '@site/src/utils/recentArticles';
import DocActionsMenu from '@site/src/components/DocActionsMenu';
import DocTOCMenu from '@site/src/components/DocTOCMenu';
import styles from './styles.module.css';

type BreadcrumbItem = {
  type: 'category';
  label: string;
  href: string;
  linkUnlisted: false;
};

type NavbarEntry = {
  type?: string;
  docId?: string;
  id?: string;
  label?: string;
  to?: string;
  href?: string;
  sidebarId?: string;
  items?: NavbarEntry[];
};

const contextBreadcrumb = (label: string, href: string): BreadcrumbItem => ({
  type: 'category',
  label,
  href,
  linkUnlisted: false,
});

function getNavigationBreadcrumbs(
  sidebar: ReturnType<typeof useDocsSidebar>,
  navbarItems: NavbarEntry[],
  docId: string,
  permalink: string,
): BreadcrumbItem[] {
  if (!sidebar) return [];

  const group = navbarItems.find((item) => (
    item.type === 'dropdown' && item.items?.some((child) => child.type === 'docSidebar' && child.sidebarId === sidebar.name)
  ));
  const section = group?.items?.find((item) => item.type === 'docSidebar' && item.sidebarId === sidebar.name);
  const firstSidebarItem = sidebar.items[0];
  const sectionHref = section?.to ?? (firstSidebarItem ? findFirstSidebarItemLink(firstSidebarItem) : undefined);
  const context: BreadcrumbItem[] = [];

  if (group?.label && group.to) context.push(contextBreadcrumb(group.label, group.to));
  if (section?.label && sectionHref) context.push(contextBreadcrumb(section.label, sectionHref));

  // A navbar entry may link directly to the first document of a sidebar instead
  // of exposing that sidebar as a dropdown. In that case Docusaurus has no
  // sidebar parent to use for breadcrumbs, so retain the direct entry as the
  // navigation context (for example, “人生丰富” → “人生厚度”).
  if (!section) {
    const navbarEntry = navbarItems
      .flatMap((item) => item.items ?? [])
      .find((item) => (
        (item.type === 'doc' || item.type === 'link') &&
        ((item.docId ?? item.id) === docId || (item.to ?? item.href) === permalink) &&
        item.label &&
        (item.to ?? item.href)
      ));
    const sidebarRoot = firstSidebarItem as {type?: string; docId?: string; href?: string; label?: string};
    const directEntry = navbarEntry ?? (
      sidebarRoot.type === 'link' && sidebarRoot.docId === docId ? {
        label: sidebarRoot.label,
        href: sidebarRoot.href,
      } : undefined
    );
    const directHref = directEntry?.to ?? directEntry?.href;
    if (directEntry?.label && directHref) context.push(contextBreadcrumb(directEntry.label, directHref));
  }
  return context;
}

export default function DocBreadcrumbs(): ReactNode {
  const breadcrumbs = useSidebarBreadcrumbs();
  const sidebar = useDocsSidebar();
  const themeConfig = useThemeConfig();
  const homePageRoute = useHomePageRoute();
  const {frontMatter, metadata, toc} = useDoc();
  const [tool, setTool] = useState<Tool | null>(null);
  const slug = metadata.permalink.replace(/\/$/, '');
  const previousVisit = React.useMemo(() => lastVisit(slug), [slug]);
  const [rail, setRail] = useState<Element | null>(null);
  useEffect(() => {
    const desktop = matchMedia('(min-width: 1280px)');
    const sync = () => setRail(desktop.matches ? document.querySelector('[data-rail-actions]') : null);
    sync();
    desktop.addEventListener('change', sync);
    return () => desktop.removeEventListener('change', sync);
  });
  const showActions = !frontMatter.hide_title && !['/about', '/resume', '/speech', '/publications', '/contact', '/links'].includes(metadata.permalink.replace(/\/$/, ''));
  const mobile = useWindowSize() === 'mobile';
  const hasTOC = !frontMatter.hide_table_of_contents && toc.length > 0;

  // Keep the complete path in structured data; the H1 identifies the current page.
  const parents = breadcrumbs?.slice(0, -1) ?? [];
  const contextParents = getNavigationBreadcrumbs(
    sidebar,
    themeConfig.navbar.items as NavbarEntry[],
    metadata.id,
    metadata.permalink,
  );
  const visibleParents = [...contextParents, ...parents].filter((item, index, all) => (
    index === 0 || item.label !== all[index - 1].label
  ));
  const renderItems = (items: typeof visibleParents) => items.map((item, index) => {
    const href = item.type === 'category' && item.linkUnlisted ? undefined : item.href;
    return (
      <li className="breadcrumbs__item" key={`${item.label}-${index}`}>
        {href ? <Link className="breadcrumbs__link" to={href}>{item.label}</Link> : <span className="breadcrumbs__link">{item.label}</span>}
      </li>
    );
  });

  const structuredBreadcrumbs = [...contextParents, ...(breadcrumbs ?? [])].filter((item, index, all) => (
    index === 0 || item.label !== all[index - 1].label
  ));

  const path = (visibleParents.length > 0 || homePageRoute) && (
    <nav className={`${ThemeClassNames.docs.docBreadcrumbs} ${styles.breadcrumbsContainer}`} aria-label="当前位置">
      <ul className="breadcrumbs">
        {homePageRoute && <HomeBreadcrumbItem />}
        {renderItems(visibleParents)}
        {mobile && !visibleParents.length && (
          <li className="breadcrumbs__item"><span className="breadcrumbs__link" aria-current="page">{metadata.title}</span></li>
        )}
      </ul>
    </nav>
  );

  return (
    <>
      {tool && <ArticleTools tool={tool} slug={slug} previousVisit={previousVisit} onClose={() => setTool(null)} />}
      <DocBreadcrumbsStructuredData breadcrumbs={structuredBreadcrumbs as any} />
      {(hasTOC || (mobile && (path || showActions))) && (
        <span hidden data-doc-toc-anchor>
          <DocTOCMenu key={metadata.permalink + Boolean(tool)} hasTOC={hasTOC}
            breadcrumbs={mobile && path} actions={mobile && showActions && <DocActionsMenu onTool={setTool} share compact />} />
        </span>
      )}
      {!mobile && (
        <div className={styles.breadcrumbsRow}>
          {path}
          {showActions && (rail ? createPortal(<DocActionsMenu onTool={setTool} share />, rail) : (
            <div className={styles.actions} aria-label="文章操作">
              <DocActionsMenu onTool={setTool} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
