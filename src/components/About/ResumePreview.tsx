import type {ReactNode} from 'react';
import styles from './resume.module.css';

const {href} = require('@generated/resume-pdf/default/download.json');

export default function ResumePreview({children}: {children: ReactNode}) {
  return <>
    <div className={styles.files}>
      <a href={href} data-resume-pdf target="_blank" rel="noopener noreferrer">打开 PDF →</a>
      <small>A4 · 2 页</small>
    </div>
    <div className={styles.resume} data-resume>{children}</div>
  </>;
}
