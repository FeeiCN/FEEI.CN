import UpdatesLink from '@site/src/components/UpdatesLink';
import {useEffect, useState, type ReactNode} from 'react';
import clsx from 'clsx';
import OriginalNavbarSearch from '@theme-original/Navbar/Search';
import type {Props} from '@theme/Navbar/Search';
import MusicButton from '@site/src/components/GlobalMusicPlayer/NavbarButton';
import styles from './styles.module.css';

export default function NavbarSearch(props: Props): ReactNode {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return <>
    <UpdatesLink />
    <OriginalNavbarSearch {...props} className={clsx(props.className, styles.search)} />
    <MusicButton />
    <span data-mobile-toc-slot className={styles.tocSlot}>
      {!ready && <button className={styles.earlyTOC} data-early-toc="" type="button" aria-label="本页目录">
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h.1M4 12h.1M4 18h.1M8 6h12M8 12h12M8 18h12" />
        </svg>
      </button>}
    </span>
  </>;
}
