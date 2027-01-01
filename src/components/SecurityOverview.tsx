import Link from '@docusaurus/Link';
import {securityChapters} from '@site/config/securityChapters';

export default function SecurityOverview() {
  return <div className="topic-guide security-overview">
    <ol>{securityChapters.map(({slug, label, description}) => (
      <li key={slug}>
        <Link to={slug}><strong>{label}</strong><small>{description}</small></Link>
      </li>
    ))}</ol>
  </div>;
}
