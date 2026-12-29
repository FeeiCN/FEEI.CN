import {useLayoutEffect, useState} from 'react';

export function useRailPreference(side: 'left' | 'right') {
  const key = `feei:rail:${side}`;
  const [collapsed, setCollapsed] = useState(false);

  useLayoutEffect(() => {
    document.documentElement.removeAttribute(`data-collapsed-${side}`);
    try {
      setCollapsed(localStorage.getItem(key) === 'collapsed');
    } catch {}
  }, [key, side]);

  function toggle() {
    try {
      localStorage.setItem(key, collapsed ? 'expanded' : 'collapsed');
    } catch {}
    setCollapsed(!collapsed);
  }

  return [collapsed, toggle] as const;
}
