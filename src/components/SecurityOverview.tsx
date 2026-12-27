import Link from '@docusaurus/Link';
import {securityChapters} from '@site/config/securityChapters';

export default function SecurityOverview() {
  return <div className="topic-guide security-overview">
    <ol>{securityChapters.map(({slug, label, question}) => (
      <li key={slug}>
        <Link to={slug}><strong>{question}</strong><small>{label}</small></Link>
      </li>
    ))}</ol>
  </div>;
}
