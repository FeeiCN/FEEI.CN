import Link from '@docusaurus/Link';
import {useDocsSidebar} from '@docusaurus/plugin-content-docs/client';
import {countArticles} from '@site/src/utils/countArticles';

const questions: Record<string, string> = {
  '/security-system': '一道检查失效，怎样限制损失、维持服务？',
  '/security-threats': '用真实事件和 AI 放大的攻击压力检验假设。',
  '/security-organization': '谁能叫停业务，谁负责恢复，谁接受风险？',
  '/software': '在真正执行操作的地方核对权限。',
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
