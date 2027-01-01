import React, {useContext, type CSSProperties} from 'react';
import Content from '@theme-original/CodeBlock/Content';
import type {Props} from '@theme/CodeBlock/Content';
import {useCodeBlockContext} from '@docusaurus/theme-common/internal';
import {TokenColors} from '@site/src/utils/tokenColors';
import styles from './styles.module.css';

export default function CodeContent(props: Props) {
  const colors = useContext(TokenColors);
  const {metadata, wordWrap} = useCodeBlockContext();
  const {code, codeInput, lineNumbersStart, lineClassNames} = metadata;
  if (!colors || codeInput.replace(/\r?\n$/, '') !== code || lineNumbersStart !== undefined || Object.keys(lineClassNames).length) {
    return <Content {...props} />;
  }
  return (
    <pre tabIndex={0} ref={wordWrap.codeBlockRef} className={[styles.block, props.className, 'thin-scrollbar'].join(' ')}>
      <code data-highlight="shiki">{colors.map(([from, light, dark], i) => (
        <span key={from} style={{'--light': light, '--dark': dark} as CSSProperties}>
          {code.slice(i ? from : 0, colors[i + 1]?.[0])}
        </span>
      ))}</code>
    </pre>
  );
}
