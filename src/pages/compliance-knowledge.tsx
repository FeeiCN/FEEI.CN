import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import ComplianceKnowledge from '../components/ComplianceKnowledge';
import styles from '../components/ComplianceKnowledge/styles.module.css';

export default function ComplianceKnowledgePage() {
  return <Layout title="合规知识查询" description="沿原文证据查询安全合规文档、标准版本、引用关系与试点条款，检查明确替代关系和原文缺项。">
    <main className="container margin-bottom--lg">
      <header className={styles.pageHeader}>
        <p><Link to="/cybersecurity-laws">安全合法合规</Link> / 合规知识查询</p>
        <h1>合规知识查询</h1>
        <p>查条款出处、核对标准换版影响，追溯引用原文。</p>
      </header>
      <ComplianceKnowledge />
    </main>
  </Layout>;
}
