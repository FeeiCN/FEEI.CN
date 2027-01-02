import React from 'react';
import Link from '@docusaurus/Link';
import {articleKey, runKey, useActivity, useMarker} from '../utils/activity';
import styles from './UpdatesLink.module.css';

const recent = require('@generated/home-records-plugin/default/updatesSeen.json') as string[];
export default function UpdatesLink() {
  const seen = useMarker(articleKey);
  const since = useMarker(runKey);
  const {feed} = useActivity(!!since);
  const index = seen ? recent.indexOf(seen.slice(0, 12)) : 0;
  const articles = index < 0 ? recent.length : index;
  const tasks = since ? feed?.rows.filter(row => row.updated > since).length || 0 : 0;
  const count = articles + tasks;
  const label = count > 99 ? '99+' : String(count);
  return <Link className={styles.updates} to={tasks && !articles ? '/updates/?view=runs' : '/updates/'}
    aria-label={'自动化动态' + (count ? '，' + label + ' 条未读' : '')} title="自动化动态">
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12h4l3-8 4 16 3-8h4"/>
    </svg>
    <span>自动化动态</span>{count > 0 && <b>{label}</b>}
  </Link>;
}
