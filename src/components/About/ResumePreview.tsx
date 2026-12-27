import {useEffect, useState} from 'react';
import styles from '@site/src/css/about.module.css';

export default function ResumePreview({version}: {version: string}) {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const screen = window.matchMedia('(min-width: 997px)');
    const update = () => setDesktop(screen.matches);
    update();
    screen.addEventListener('change', update);
    return () => screen.removeEventListener('change', update);
  }, []);
  const file = 'https://feei.cn/media/files/about/feei-resume-' + version.replaceAll('-', '');
  return <>
    <div className={styles.files}>
      <a href={file + '.pdf'} target="_blank" rel="noopener noreferrer">打开 PDF ↗</a>
      <a href={file + '.pages'} download>下载 Pages</a>
      <small>版本 {version}</small>
    </div>
    {desktop && <iframe className={styles.preview} loading="lazy" src={file + '.pdf'} title="吴飞飞简历 PDF" />}
  </>;
}
