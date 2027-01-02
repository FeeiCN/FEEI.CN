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

export default function CodeContent(props: Props) {
  useMobileWrap();
  const colors = useContext(TokenColors);
  const {metadata, wordWrap} = useCodeBlockContext();
  const {code, codeInput, lineNumbersStart, lineClassNames} = metadata;
  const className = clsx(props.className, !code.includes('\n') && 'singleLineCode');
  if (!colors || codeInput.replace(/\r?\n$/, '') !== code || lineNumbersStart !== undefined || Object.keys(lineClassNames).length) {
    return <Content {...props} className={className} />;
  }
  return (
    <pre tabIndex={0} ref={wordWrap.codeBlockRef} className={clsx(styles.block, className, 'thin-scrollbar')}>
      <code data-highlight="shiki">{colors.map(([from, light, dark], i) => (
        <span key={from} style={{'--light': light, '--dark': dark} as CSSProperties}>
          {code.slice(i ? from : 0, colors[i + 1]?.[0])}
        </span>
      ))}</code>
    </pre>
  );
}
