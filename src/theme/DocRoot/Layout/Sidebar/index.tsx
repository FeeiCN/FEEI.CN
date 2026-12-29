import React, {useLayoutEffect, useRef} from 'react';
import clsx from 'clsx';
import {ThemeClassNames} from '@docusaurus/theme-common';
import {useDocsSidebar} from '@docusaurus/plugin-content-docs/client';
import {useLocation} from '@docusaurus/router';
import DocSidebar from '@theme/DocSidebar';
import ExpandButton from '@theme/DocRoot/Layout/Sidebar/ExpandButton';
import type {Props} from '@theme/DocRoot/Layout/Sidebar';
import {useRailPreference} from '@site/src/utils/useRailPreference';
import styles from '@docusaurus/theme-classic/lib/theme/DocRoot/Layout/Sidebar/styles.module.css';

export default function DocRootLayoutSidebar({sidebar, setHiddenSidebarContainer}: Props) {
  const {pathname} = useLocation();
  const current = useDocsSidebar();
  const [collapsed, toggle] = useRailPreference('left');
  const rail = useRef<HTMLElement>(null);
  const restoreFocus = useRef(false);

  useLayoutEffect(() => {
    setHiddenSidebarContainer(collapsed);
    if (restoreFocus.current) {
      rail.current?.querySelector<HTMLButtonElement>('.docRailToggle[aria-expanded="false"]')?.focus({preventScroll: true});
      restoreFocus.current = false;
    }
  }, [collapsed, setHiddenSidebarContainer]);

  return (
    <aside ref={rail} className={clsx(ThemeClassNames.docs.docSidebarContainer, styles.docSidebarContainer,
      collapsed && styles.docSidebarContainerHidden)}>
      <div key={current?.name} className={styles.sidebarViewport}>
        <DocSidebar sidebar={sidebar} path={pathname} isHidden={collapsed}
          onCollapse={() => { restoreFocus.current = true; toggle(); }} />
        {collapsed && <ExpandButton toggleSidebar={toggle} />}
      </div>
    </aside>
  );
}
