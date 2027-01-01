import React, {type ReactNode} from 'react';
import clsx from 'clsx';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import Heading from '@theme/Heading';
import type {Props} from '@theme/MDXComponents/Heading';
import DocTitleWithIcon from '@site/src/components/DocTitleWithIcon';
import DocArticleHeader from '@site/src/components/DocArticleHeader';
import {getDocIcon} from '@site/src/utils/docIcons';

function textFromChildren(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }

  if (Array.isArray(children)) {
    return children.map(textFromChildren).join('');
  }

  if (React.isValidElement<{children?: ReactNode}>(children)) {
    return textFromChildren(children.props.children);
  }

  return '';
}

function hasManualNumber(children: ReactNode): boolean {
  const text = textFromChildren(children).trim();
  return /^(?:(?:\d{1,2}(?:\.\d{1,2})*[.、．]?|[一二三四五六七八九十]{1,3}[、.．]|[（(][一二三四五六七八九十]{1,3}[）)])\s)/.test(text);
}

function headingPhrases(children: ReactNode) {
  if (typeof children !== 'string' || !/[，、；：？！]/.test(children)) return children;
  return children.split(/(?<=[，、；：？！])/u).map((part, i) =>
    part.length > 1 && part.length <= 16 ? <span className="headingPhrase" key={i}>{part}</span> : part);
}

export default function MDXHeading(props: Props): ReactNode {
  let icon: string | undefined;
  let hasExplicitTitle = false;
  let isStandard = false;
  try {
    const {frontMatter, contentTitle} = useDoc();
    icon = getDocIcon(frontMatter as Record<string, unknown>);
    hasExplicitTitle = typeof contentTitle !== 'undefined';
    isStandard = (frontMatter as Record<string, unknown>).standard_source === true;
  } catch {
    icon = undefined;
  }
  const shouldDecorate = props.as === 'h1' && !!icon;
  const manualNumber = (props.as === 'h2' || props.as === 'h3') && (isStandard || hasManualNumber(props.children));

  const heading = (
    <Heading
      {...props}
      className={clsx(props.className, manualNumber && 'doc-heading--manual-number')}
    >
      {shouldDecorate ? (
        <DocTitleWithIcon icon={icon}>{props.children}</DocTitleWithIcon>
      ) : (
        headingPhrases(props.children)
      )}
    </Heading>
  );

  return props.as === 'h1' && hasExplicitTitle ? (
    <DocArticleHeader as="div">{heading}</DocArticleHeader>
  ) : (
    heading
  );
}
