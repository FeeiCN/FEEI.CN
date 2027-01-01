import React, {useEffect, useRef, useState} from 'react';
import Magnifier from './Magnifier';
import styles from './styles.module.css';

export default function SearchBar() {
  const trigger = useRef(null);
  const dialog = useRef(null);
  const input = useRef(null);
  const [Panel, setPanel] = useState(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);
  const [shortcutLabel, setShortcutLabel] = useState('⌘ K');

  function show() {
    if (!dialog.current.open) dialog.current.showModal();
    input.current.focus();
    input.current.select();
    setOpen(true);
  }
  function close() {
    dialog.current.close();
  }
  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setShortcutLabel('Ctrl K');
    function shortcut(event) {
      if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      event.stopPropagation();
      show();
    }
    document.addEventListener('feei:open-search', show);
    document.addEventListener('keydown', shortcut);
    window.feeiTakeSearch?.();
    // Keep the same input, selection and IME session across hydration.
    if (dialog.current.open) {
      setText(input.current.value);
      setOpen(true);
    }
    return () => {
      document.removeEventListener('feei:open-search', show);
      document.removeEventListener('keydown', shortcut);
    };
  }, []);

  useEffect(() => {
    if (!open || Panel) return;
    let active = true;
    setFailed(false);
    import('./SearchPanel').then(module => {
      if (active) setPanel(() => module.default);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [open, Panel]);

  return <>
    <button type="button" data-feei-search="" ref={trigger} className={styles.trigger} aria-label="搜索" aria-keyshortcuts="Meta+k Control+k"
      aria-haspopup="dialog" aria-expanded={open} onClick={show}>
      <Magnifier /><span>搜索</span><kbd>{shortcutLabel}</kbd>
    </button>
    <dialog id="quick-search" ref={dialog} className={styles.panel} aria-label="站内搜索" suppressHydrationWarning
      onClick={event => { if (event.target === event.currentTarget) close(); }}
      onClose={() => {
        if (dialog.current?.open) return;
        setOpen(false);
        setText('');
        input.current.value = '';
        trigger.current.focus({preventScroll: true});
      }}>
      <form className={styles.field} action="/search/" method="get">
        <Magnifier />
        <input id="quick-search-input" name="q" ref={input} role="combobox" aria-label="搜索文章和章节"
          aria-expanded={Boolean(open && Panel)} aria-controls="quick-results" autoComplete="off" enterKeyHint="search"
          placeholder="搜索文章和章节…" onInput={event => setText(event.currentTarget.value)} />
        <button type="button" data-search-close="" aria-label="关闭搜索" onClick={close}><span>Esc</span></button>
      </form>
      {Panel && open ? <Panel text={text} input={input} close={close} /> :
        <div id="quick-results" role="status" className={styles.label}>
          {failed ? '搜索建议加载失败，可按回车搜索全文' : '输入关键词，按回车搜索全文'}
        </div>}
    </dialog>
  </>;
}
