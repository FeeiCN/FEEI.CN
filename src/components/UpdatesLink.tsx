import React from 'react';
import Link from '@docusaurus/Link';
import {articleKey, runKey, pendingTasks, readCount, useActivity, useMarker} from '../utils/activity';
import styles from './UpdatesLink.module.css';

const recent = require('@generated/home-records-plugin/default/updatesSeen.json') as [string, boolean][];
export default function UpdatesLink() {
  const seen = useMarker(articleKey);
  const since = useMarker(runKey);
  const {feed} = useActivity(!!since);
  const articles = readCount(recent, seen);
  const tasks = since && feed ? pendingTasks(feed).filter(t => t.lastFailure!.updated > since).length : 0;
  const count = articles + tasks;
  const label = count > 99 ? '99+' : String(count);
  return <Link className={styles.updates} to="/updates/"
    aria-label={'自动化动态' + (count ? '，' + label + ' 条未读' : '')} title="自动化动态">
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12h4l3-8 4 16 3-8h4"/>
    </svg>
    <span>自动化动态</span>{count > 0 && <b>{label}</b>}
  </Link>;
}
