import React, {useEffect, useRef} from 'react';
import DocItemTOCDesktop from '@theme/DocItem/TOC/Desktop';
import styles from './styles.module.css';

export default function ReadingGuide() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = root.current!;
    const pane = box.parentElement!;
    const [track, range] = box.querySelectorAll('path');
    const links = Array.from(box.querySelectorAll<HTMLAnchorElement>('.table-of-contents__link'));
    const headings = links.flatMap((link, index) => {
      const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      return target ? [{target, index}] : [];
    });
    const navbar = document.querySelector('.navbar');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let first = -1;
    let last = -1;
    let current = -1;
    let rows: {x: number; top: number; bottom: number}[] = [];

    // The TOC follows document order. Only measure the two viewport boundaries.
    function sectionAt(y: number) {
      let low = 0;
      let high = headings.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (headings[mid].target.getBoundingClientRect().top <= y) low = mid + 1;
        else high = mid;
      }
      return headings[low - 1]?.index ?? -1;
    }

    function update(resized = false) {
      if (!rows.length) return;
      const top = navbar?.getBoundingClientRect().bottom ?? 0;
      const to = sectionAt(innerHeight - 1);
      const from = to < 0 ? -1 : Math.max(0, sectionAt(top + 12));
      const active = to < 0 ? -1 : Math.max(0, sectionAt(top + 48));
      if (!resized && first === from && last === to && current === active) return;
      links[current]?.removeAttribute('aria-current');
      links[active]?.setAttribute('aria-current', 'location');
      range.style.clipPath = from < 0 ? 'inset(100% 0 0)' :
        `inset(${rows[from].top}px 0 ${box.offsetHeight - rows[to].bottom}px 0)`;
      if (active >= 0 && (resized || current !== active) && !pane.matches(':hover, :focus-within')) {
        const rect = links[active].getBoundingClientRect();
        const bounds = pane.getBoundingClientRect();
        if (rect.top < bounds.top || rect.bottom > bounds.bottom) {
          const top = rect.top - bounds.top - pane.clientHeight / 3;
          const instant = motion.matches || Math.abs(top) > pane.clientHeight * 2;
          pane.scrollBy({top, behavior: instant ? 'instant' : 'smooth'});
        }
      }
      first = from;
      last = to;
      current = active;
    }
    function layout() {
      const bounds = box.getBoundingClientRect();
      rows = [];
      if (!bounds.width) return;
      let path = '';
      links.forEach(link => {
        const rect = link.getBoundingClientRect();
        const x = rect.left - bounds.left + 1;
        const top = rect.top - bounds.top;
        const previous = rows.at(-1);
        if (!previous) path = `M${x} ${top}`;
        else if (previous.x !== x) path += ` V${previous.bottom - 4} L${x} ${top + 4}`;
        rows.push({x, top, bottom: rect.bottom - bounds.top});
      });
      if (rows.length) path += ` V${rows.at(-1)!.bottom}`;
      track.setAttribute('d', path);
      range.setAttribute('d', path);
      update(true);
    }
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => update());
    };
    const observer = new ResizeObserver(layout);
    observer.observe(box);
    const article = document.querySelector('.theme-doc-markdown');
    if (article) observer.observe(article);
    window.addEventListener('scroll', schedule, {passive: true});
    window.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);
  return <div ref={root} className={styles.guide}>
    <svg aria-hidden="true" width="100%" height="100%" fill="none" strokeLinejoin="round">
      <path stroke="var(--feei-nav-guide)" />
      <path stroke="currentColor" strokeWidth="2" />
    </svg>
    <DocItemTOCDesktop />
  </div>;
}
