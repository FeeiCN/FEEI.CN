import React, {useEffect, useRef} from 'react';
import {Markmap} from '@markmap/view';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import {useColorMode} from '@docusaurus/theme-common';
import styles from './styles.module.css';

type Node = NonNullable<Markmap['tree']>;

function heading(id: string, label: string, link = true): Node {
  const text = {type: 'text' as const, value: label};
  return {
    id, type: 'heading', data: {}, notes: [], children: [],
    content: link ? [{type: 'link', url: '#' + encodeURIComponent(id), children: [text]}] : [text],
  };
}

export default function MindMap({onClose}: {onClose: () => void}) {
  const {metadata, toc} = useDoc();
  const {colorMode} = useColorMode();
  const svg = useRef<SVGSVGElement>(null);
  const map = useRef<Markmap | null>(null);
  const label = (id: string, fallback: string) =>
    document.getElementById(id)?.textContent?.replace(/[\u200b#]+$/, '').trim() || fallback;
  useEffect(() => {
    const element = svg.current!;
    const root = heading('article-root', metadata.title, false);
    const parents = [{level: 0, node: root}];
    for (const {id, value, level} of toc) {
      while (parents.length > 1 && parents.at(-1)!.level >= level) parents.pop();
      const node = heading(id, label(id, value));
      parents.at(-1)!.node.children.push(node);
      parents.push({level, node});
    }
    const narrow = element.clientWidth < 600;
    const mm = Markmap.create(element, root, {
      colorScheme: colorMode, duration: 160, fitPadding: narrow ? 9 : 16, fitMaxScale: 1.55,
      wrapWidth: narrow ? 136 : 246, levelGap: narrow ? 32 : 72, siblingGap: narrow ? 16 : 11, highlight: false,
      foldLevel: toc.length > 15 || narrow ? 1 : 2,
    });
    const labels = new Map(toc.map(item => ['#' + encodeURIComponent(item.id), label(item.id, item.value)]));
    function nameLinks() {
      element.querySelectorAll('a[href]:not([aria-label])').forEach(link => {
        const text = labels.get(link.getAttribute('href')!);
        if (text) link.setAttribute('aria-label', text);
        link.removeAttribute('target');
      });
    }
    nameLinks();
    const links = new MutationObserver(nameLinks);
    links.observe(element, {childList: true, subtree: true});
    map.current = mm;
    const observer = new ResizeObserver(() => mm.fit());
    observer.observe(element);
    return () => {
      links.disconnect();
      observer.disconnect();
      mm.destroy();
      map.current = null;
    };
  }, [toc, metadata.title, colorMode]);

  function jump(id: string) {
    if (!toc.some(item => item.id === id)) return;
    onClose();
    requestAnimationFrame(() => {
      window.location.hash = encodeURIComponent(id);
      document.getElementById(id)?.scrollIntoView();
    });
  }

  return <>
    <div className={styles.controls}>
      <select aria-label="跳转到章节" value="" onChange={event => jump(event.target.value)}>
        <option value="">跳转到章节</option>
        {toc.map(item => <option key={item.id} value={item.id}>{label(item.id, item.value)}</option>)}
      </select>
      <button type="button" onClick={() => { map.current?.expandAll(); map.current?.fit(); }}>展开</button>
      <button type="button" onClick={() => { map.current?.foldToLevel(1); map.current?.fit(); }}>收起</button>
      <button type="button" aria-label="缩小" onClick={() => map.current?.zoomOut()}>−</button>
      <button type="button" aria-label="放大" onClick={() => map.current?.zoomIn()}>＋</button>
      <button type="button" onClick={() => map.current?.fit()}>适配</button>
    </div>
    <svg ref={svg} className={styles.map} aria-label={metadata.title + ' · 章节关系'} onClickCapture={event => {
      const link = (event.target as Element).closest('a');
      const href = link?.getAttribute('href') || link?.getAttribute('xlink:href');
      if (href?.startsWith('#')) {
        event.preventDefault();
        jump(decodeURIComponent(href.slice(1)));
      }
    }} />
    <p className={styles.note}>点章节名跳到正文，点圆点展开或收起分支。</p>
  </>;
}
