import {getItsHoverIcon} from './ItsHoverIcon';

const GitHubIcon = getItsHoverIcon('github-icon');

export default function GitHubProfileLink({about = false}: {about?: boolean}) {
  return (
    <a className="githubProfile" href="https://github.com/FeeiCN" target="_blank" rel="noopener noreferrer">
      {GitHubIcon && <GitHubIcon size={17} strokeWidth={1.8} disableHover />}
      {about ? 'GitHub @FeeiCN' : '在 GitHub 上关注我'}
      {!about && <span aria-hidden="true">↗</span>}
    </a>
  );
}
