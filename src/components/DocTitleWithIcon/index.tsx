import React, {type ReactNode} from 'react';
import clsx from 'clsx';
import SidebarIcon from '@site/src/components/SidebarIcon';
import {useDoc} from '@docusaurus/plugin-content-docs/client';

type Props = {
  icon?: string;
  children: ReactNode;
  className?: string;
};

export default function DocTitleWithIcon({icon, children, className}: Props) {
  let isStandard = false;
  let headline: unknown;
  try {
    const frontMatter = useDoc().frontMatter as Record<string, unknown>;
    isStandard = frontMatter.standard_source === true;
    headline = frontMatter.headline;
  } catch {
    // Titles can also be rendered outside documentation pages.
  }
  const standard = isStandard && typeof children === 'string'
    ? children.match(/^((?:GB(?:\/[TZ])?|G[MA]\/T)\s+\d+(?:\.\d+)*[-—–]\d{4})\s+(.+)$/)
    : null;
  const title = standard ? (
    <>
      <span className="docTitleIdentifier">{standard[1]}</span>{' '}
      <span className="docTitleName">{standard[2].split(/(第\s*\d+\s*部分|信息安全技术)/).map((part, index) => (
        /^(?:第\s*\d+\s*部分|信息安全技术)$/.test(part)
          ? <span className="docTitlePhrase" key={index}>{part}</span>
          : part
      ))}</span>
    </>
  ) : Array.isArray(headline) && headline.every(part => typeof part === 'string') && headline.length === 2
    ? <><span data-headline="">{headline[0]}<span className="docHeadlineBreak">，</span></span><span data-headline="">{headline[1]}</span></>
    : children;
  if (!icon) {
    return <>{title}</>;
  }

  return (
    <span className={clsx('docTitleWithIcon', className)}>
      <SidebarIcon icon={icon} className="docTitleIcon" />
      <span>{title}</span>
    </span>
  );
}
