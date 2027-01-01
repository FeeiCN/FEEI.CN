import type {ReactNode} from 'react';
import styles from '@site/src/css/about.module.css';

export default function ResumePreview({version, children}: {version: string; children: ReactNode}) {
  const file = 'https://feei.cn/media/files/about/feei-resume-' + version.replaceAll('-', '');
  return <>
    <div className={styles.files}>
      <a href={file + '.pdf'} target="_blank" rel="noopener noreferrer">打开 PDF →</a>
      <a href={file + '.pages'} download>下载 Pages</a>
      <small>版本 {version}</small>
    </div>
    <div className={styles.resume}>{children}</div>
  </>;
}
