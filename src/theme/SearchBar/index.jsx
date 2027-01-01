import React, {useEffect, useRef, useState} from 'react';
import {useHistory} from '@docusaurus/router';
import Magnifier from './Magnifier';
import styles from './styles.module.css';

const loadPanel = () => import('./SearchPanel');

export default function SearchBar() {
  const trigger = useRef(null);
  const [Panel, setPanel] = useState(null);
  const [open, setOpen] = useState(false);
  const [shortcutLabel, setShortcutLabel] = useState('⌘ K');
  const history = useHistory();

  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setShortcutLabel('Ctrl K');
    function shortcut(event) {
      if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(true);
      document.getElementById('quick-search-input')?.select();
    }
    const show = () => setOpen(true);
    document.addEventListener('feei:open-search', show);
    document.addEventListener('keydown', shortcut);
    if (window.feeiTakeSearch?.()) show();
    return () => {
      document.removeEventListener('feei:open-search', show);
      document.removeEventListener('keydown', shortcut);
    };
  }, []);

  useEffect(() => {
    if (!open || Panel) return;
    let active = true;
    const cancel = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', cancel);
    loadPanel().then(module => {
      if (active) setPanel(() => module.default);
    }).catch(() => {
      if (active) { setOpen(false); history.push('/search/'); }
    });
    return () => { active = false; document.removeEventListener('keydown', cancel); };
  }, [open, Panel, history]);

  return <>
    <button type="button" data-feei-search="" ref={trigger} className={styles.trigger} aria-label="搜索" aria-keyshortcuts="Meta+k Control+k"
      aria-haspopup="dialog" aria-expanded={open} aria-busy={open && !Panel} onClick={() => setOpen(true)}>
      <Magnifier /><span>搜索</span><kbd>{shortcutLabel}</kbd>
    </button>
    {Panel && <Panel open={open} setOpen={setOpen} trigger={trigger} />}
  </>;
}
