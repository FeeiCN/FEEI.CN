import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Popover, Portal} from '@chakra-ui/react';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import UnorderedListIcon from '@site/src/components/ItsHoverIcon/icons/unordered-list-icon';
import TOCItems from '@theme/TOCItems';
import styles from './styles.module.css';

export default function DocTOCMenu({hasTOC, breadcrumbs, actions}: {
  hasTOC: boolean;
  breadcrumbs: React.ReactNode;
  actions: React.ReactNode;
}) {
  const label = hasTOC ? '本页目录' : '本页导航';
  const {toc, frontMatter} = useDoc();
  const [open, setOpen] = useState(false);

  const links = useRef<HTMLElement>(null);
  const [slot, setSlot] = useState<Element | null>(null);

  useEffect(() => {
    setSlot(document.querySelector('[data-mobile-toc-slot]'));
  }, []);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const nav = links.current;
      if (!nav) return;
      const headings = Array.from(nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'));
      const top = document.querySelector('.navbar')?.getBoundingClientRect().bottom ?? 0;
      const active = headings.filter(link => {
        const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)));
        return heading && heading.getBoundingClientRect().top <= top + 48;
      }).pop() ?? headings[0];
      if (!active) return;
      active.setAttribute('aria-current', 'location');
      nav.scrollTop += active.getBoundingClientRect().top - nav.getBoundingClientRect().top - nav.clientHeight / 3;
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  if (!slot) return null;
  return createPortal(
    <Popover.Root open={open} onOpenChange={({open}) => setOpen(open)} lazyMount unmountOnExit
      positioning={{placement: 'bottom-end', strategy: 'fixed', gutter: 6, hideWhenDetached: true}}>
      <Popover.Trigger asChild>
        <button type="button" className={styles.trigger} aria-label={label} title={label}>
          <UnorderedListIcon size={23} strokeWidth={1.6} />
        </button>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content className={styles.content} aria-label={label}>
            {!hasTOC && breadcrumbs}
            {hasTOC && <>
              <Popover.Title className={styles.title}>{label}</Popover.Title>
              <nav ref={links} className={styles.links} aria-label="本页章节" onClick={(event) => {
                if (event.target instanceof Element && event.target.closest('a[href^="#"]')) setOpen(false);
              }}>
                <TOCItems toc={toc} minHeadingLevel={frontMatter.toc_min_heading_level}
                  maxHeadingLevel={frontMatter.toc_max_heading_level}
                  linkClassName="table-of-contents__link" />
              </nav>
            </>}
            {actions}
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>,
    slot,
  );
}
