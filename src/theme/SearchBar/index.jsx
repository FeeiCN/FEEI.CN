import {applyTrailingSlash} from '@docusaurus/utils-common';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Magnifier from './Magnifier';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Dialog, Portal} from '@chakra-ui/react';
import {useHistory} from '@docusaurus/router';
import {featuredReading} from '@site/src/data/featuredReading';
import styles from './styles.module.css';

const recentKey = 'feei:recent-searches';
function recent() {
  try {
    return JSON.parse(localStorage.getItem(recentKey) || '[]').filter(q => typeof q === 'string').slice(0, 4);
  } catch { return []; }
}

export default function SearchBar() {
  const history = useHistory();
  const {siteConfig} = useDocusaurusContext();
  const input = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [selected, select] = useState('');
  const [catalog, setCatalog] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [shortcutLabel, setShortcutLabel] = useState('⌘ K');
  const [saved, setSaved] = useState([]);
  const query = text.trim();
  const full = '/search/?q=' + encodeURIComponent(query);
  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setShortcutLabel('Ctrl K');
    function shortcut(event) {
      if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(true);
      input.current?.select();
    }
    const show = () => setOpen(true);
    document.addEventListener('feei:open-search', show);
    document.addEventListener('keydown', shortcut);
    return () => {
      document.removeEventListener('feei:open-search', show);
      document.removeEventListener('keydown', shortcut);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    setSaved(recent());
    import('./catalog').then(setCatalog).catch(() => setCatalog(false));
  }, [open]);
  useEffect(() => {
    if (!open || !query || !catalog || chapters.length) return;
    const timer = setTimeout(() => catalog.searchHeadings().then(setChapters).catch(() => {}), 250);
    return () => clearTimeout(timer);
  }, [open, query, catalog, chapters.length]);

  const rows = useMemo(() => query ? (catalog ? catalog.matches(query, chapters) : []) : [
    ...saved.map(label => ({label, url: '/search/?q=' + encodeURIComponent(label), group: '最近搜索'})),
    ...featuredReading.map(({title, to}) => ({label: title, url: to, group: '推荐阅读'})),
  ], [query, catalog, chapters, saved]);
  const active = rows.findIndex(row => row.url === selected);
  useEffect(() => {
    if (active >= 0) document.getElementById('quick-hit-' + active)?.scrollIntoView({block: 'nearest'});
  }, [active]);

  function changeOpen(value) {
    setOpen(value);
    if (!value) { setText(''); select(''); }
  }
  function visit(url) {
    if (query) {
      try { localStorage.setItem(recentKey, JSON.stringify([query, ...saved.filter(q => q !== query)].slice(0, 4))); } catch {}
    }
    changeOpen(false);
    history.push(applyTrailingSlash(url, siteConfig));
  }
  function navigate(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && (active >= 0 || query)) {
      event.preventDefault();
      visit(rows[active]?.url ?? full);
    } else if (rows.length && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? active + 1 : active < 0 ? -1 : active - 1;
      select(rows[(next + rows.length) % rows.length].url);
    }
  }
  return <Dialog.Root lazyMount unmountOnExit open={open} onOpenChange={e => changeOpen(e.open)}
    initialFocusEl={() => input.current} finalFocusEl={() => trigger.current}>
    <Dialog.Trigger ref={trigger} className={styles.trigger} aria-label="搜索" aria-keyshortcuts="Meta+k Control+k">
      <Magnifier /><span>搜索</span><kbd>{shortcutLabel}</kbd>
    </Dialog.Trigger>
    <Portal>
      <Dialog.Backdrop className={styles.backdrop} />
      <Dialog.Positioner className={styles.positioner}>
        <Dialog.Content className={styles.panel} aria-describedby={undefined}>
          <div className={styles.field}>
            <Dialog.Title className={styles.hidden}>站内搜索</Dialog.Title>
            <Magnifier />
            <input ref={input} role="combobox" aria-label="搜索文章和章节" aria-expanded="true" aria-controls="quick-results"
              aria-activedescendant={active >= 0 ? 'quick-hit-' + active : undefined}
              autoComplete="off" placeholder="搜索文章和章节…" value={text}
              onChange={e => { setText(e.target.value); select(''); }} onKeyDown={navigate} />
            <Dialog.CloseTrigger aria-label="关闭搜索"><span>Esc</span></Dialog.CloseTrigger>
          </div>
          <div className={styles.list} id="quick-results" role="listbox" aria-label="搜索建议">
            {rows.map(({label, url, chapter, group, kind}, i) => <React.Fragment key={url}>
              {group && group !== rows[i - 1]?.group && <div className={styles.label} role="presentation">{group}</div>}
              <button type="button" tabIndex={-1} role="option" id={'quick-hit-' + i} aria-selected={i === active}
                className={chapter ? styles.chapter : styles.row} onClick={() => visit(url)}>
                {chapter && <span aria-hidden="true">↳</span>}{label}
                {kind && <small>{kind}</small>}
              </button>
            </React.Fragment>)}
            {!rows.length && <div className={styles.label}>{catalog === null ? '正在加载…' : '暂无快速匹配，可继续搜索全文'}</div>}
          </div>
          {query && <button type="button" className={styles.full} onClick={() => visit(full)}>查看全部搜索结果 <span>↵</span></button>}
        </Dialog.Content>
      </Dialog.Positioner>
    </Portal>
  </Dialog.Root>;
}
