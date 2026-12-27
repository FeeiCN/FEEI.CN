import Link from '@docusaurus/Link';
import {useDocsSidebar} from '@docusaurus/plugin-content-docs/client';
import {countArticles} from '@site/src/utils/countArticles';

const questions: Record<string, string> = {
  '/security-threats': '从真实事件看，哪道防线失效了？',
  '/security-organization': '谁能决定上线，谁承担风险，谁负责跟进？',
  '/security-system': '防护、响应和复测怎样衔接，才能持续有效？',
  '/software': '软件和模型怎样工作，安全边界在哪里？',
};

export default function SecurityOverview() {
  const sidebar = useDocsSidebar();
  return <div className="topic-guide">
    <ol>{sidebar?.items.map(item => {
      if (item.type !== 'category' || !item.href) return null;
      const question = questions[item.href.replace(/\/$/, '')];
      if (!question) return null;
      return <li key={item.href}>
        <Link to={item.href}><strong>{item.label}</strong><small>{countArticles(item.items)} 篇</small></Link>
        {question}
      </li>;
    })}</ol>
  </div>;
}
