import {addTrailingSlash} from '@docusaurus/utils-common';
import React, {type ReactNode} from 'react';
import clsx from 'clsx';
import {ThemeClassNames} from '@docusaurus/theme-common';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import TagsListInline from '@theme/TagsListInline';
import {issueUrl} from '@site/src/utils/issueUrl';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import GitHubProfileLink from '@site/src/components/GitHubProfileLink';
import FeaturedArticleFooter from '@site/src/components/FeaturedArticleFooter';

export default function DocItemFooter(): ReactNode {
  const {metadata, frontMatter} = useDoc();
  const {siteConfig} = useDocusaurusContext();
  const url = new URL(addTrailingSlash(metadata.permalink), siteConfig.url).href;
  const {revision_note: note, standard_source} = frontMatter as Record<string, unknown>;
  const feedback = !metadata.unlisted && !frontMatter.hide_title && metadata.permalink !== '/contact' && !/^\/\d{4}-\d\d-\d\d\/?$/.test(metadata.permalink);
  const showGitHub = metadata.source.startsWith('@site/docs/01-网络安全/') && !standard_source;
  const {tags} = metadata;

  return (
    <>
      {feedback && <div className="articleEnd" data-reading-meta="">
        {typeof note === 'string' && note.trim() && <p>修订说明　{note}</p>}
        {showGitHub && <GitHubProfileLink />}
        <a href={issueUrl(metadata.title, url)} target="_blank" rel="noopener noreferrer">反馈或纠错 ↗</a>
      </div>}
      {!frontMatter.hide_title && <span className="printSource">{standard_source ? '收录于 FEEI.CN' : '吴飞飞 · Feei'}　{url}</span>}
      <FeaturedArticleFooter />
      {tags.length > 0 && (
        <footer className={clsx(ThemeClassNames.docs.docFooter, 'docusaurus-mt-lg')}>
          <div className={clsx('row margin-top--sm', ThemeClassNames.docs.docFooterTagsRow)}>
            <div className="col"><TagsListInline tags={tags} /></div>
          </div>
        </footer>
      )}
    </>
  );
}
