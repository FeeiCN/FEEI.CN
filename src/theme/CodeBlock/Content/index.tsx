import React, {useContext, useEffect, useRef, type CSSProperties} from 'react';
import clsx from 'clsx';
import Content from '@theme-original/CodeBlock/Content';
import type {Props} from '@theme/CodeBlock/Content';
import {useCodeBlockContext} from '@docusaurus/theme-common/internal';
import {TokenColors} from '@site/src/utils/tokenColors';
import styles from './styles.module.css';

function useMobileWrap() {
  const {metadata, wordWrap} = useCodeBlockContext();
  const {codeBlockRef, isCodeScrollable, isEnabled, toggle} = wordWrap;
  const automatic = useRef(false);
  const manual = useRef(false);

  useEffect(() => {
    const pre = codeBlockRef.current;
    if (!pre || !isCodeScrollable) return;
    const mobile = window.matchMedia('(max-width: 640px)');
    const preserveLayout = metadata.lineNumbersStart !== undefined ||
      ['diff', 'patch', 'ascii', 'ansi'].includes(metadata.language) ||
      /[┌┐└┘│─├┤]|\+---+\+/.test(metadata.code);
    const updateEdge = () => {
      pre.toggleAttribute('data-more-code', mobile.matches && pre.scrollWidth - pre.clientWidth - pre.scrollLeft > 1);
    };
    const sync = () => {
      if (automatic.current !== isEnabled) manual.current = true;
      const wrap = mobile.matches && !preserveLayout;
      if (!manual.current && wrap !== isEnabled) {
        automatic.current = wrap;
        toggle();
      }
      updateEdge();
    };
    sync();
    mobile.addEventListener('change', sync);
    pre.addEventListener('scroll', updateEdge, {passive: true});
    const observer = new ResizeObserver(updateEdge);
    observer.observe(pre);
    return () => {
      observer.disconnect();
      mobile.removeEventListener('change', sync);
      pre.removeEventListener('scroll', updateEdge);
      pre.removeAttribute('data-more-code');
    };
  }, [codeBlockRef, isCodeScrollable, isEnabled, toggle, metadata.code, metadata.language, metadata.lineNumbersStart]);
}

const languageNames: Record<string, string> = {
  js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript',
  py: 'Python', python: 'Python', sh: 'Shell', shell: 'Shell', bash: 'Bash', zsh: 'Zsh',
  cpp: 'C++', csharp: 'C#', asn1: 'ASN.1', powershell: 'PowerShell', diff: 'Diff',
  patch: 'Diff', rust: 'Rust', java: 'Java', go: 'Go', haskell: 'Haskell', markup: 'HTML',
  md: 'Markdown', markdown: 'Markdown', dockerfile: 'Dockerfile',
};

function continuationIndent(line: string) {
  const indent = line.match(/^[ \t]+/)?.[0];
  if (!indent) return undefined;
  const columns = indent.replace(/\t/g, '    ').length;
  return {'--continuation': `${Math.min(columns + 2, 10)}ch`} as CSSProperties;
}

function diffClass(line: string) {
  if (/^(?:\+\+\+|---)(?:\s|$)/.test(line)) return undefined;
  if (line.startsWith('+')) return 'codeAdded';
  if (line.startsWith('-')) return 'codeRemoved';
  return undefined;
}

export default function CodeContent(props: Props) {
  useMobileWrap();
  const colors = useContext(TokenColors);
  const {metadata, wordWrap} = useCodeBlockContext();
  const {code, codeInput, language, title, lineNumbersStart, lineClassNames} = metadata;
  const single = !code.includes('\n');
  const label = !single && !title && !['text', 'plain', 'plaintext', 'none', 'txt'].includes(language)
    && (languageNames[language] ?? language.toUpperCase());
  const className = clsx(props.className, single && 'singleLineCode');
  const shiki = colors && codeInput.replace(/\r?\n$/, '') === code && lineNumbersStart === undefined;
  let offset = 0;
  let token = 0;
  return (
    <>
      {label && <span className={styles.language} aria-hidden="true">{label}</span>}
      {!shiki ? <Content {...props} className={className} /> : (
        <pre tabIndex={0} ref={wordWrap.codeBlockRef} className={clsx(styles.block, className, 'thin-scrollbar')}>
          <code data-highlight="shiki">{code.split('\n').map((line, index) => {
            const end = offset + line.length;
            const parts = [];
            while (token < colors.length && colors[token][0] < end) {
              const [from, light, dark] = colors[token++];
              parts.push(<span key={from} style={{'--light': light, '--dark': dark} as CSSProperties}>
                {code.slice(from, Math.min(end, colors[token]?.[0] ?? end))}
              </span>);
            }
            offset = end + 1;
            const change = (language === 'diff' || language === 'patch') && diffClass(line);
            return <span key={index} className={clsx('token-line', change, lineClassNames[index])}
              style={continuationIndent(line)}>
              {parts}{end < code.length ? '\n' : null}
            </span>;
          })}</code>
        </pre>
      )}
    </>
  );
}
