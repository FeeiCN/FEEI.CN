import type {ReactNode} from 'react';
import Head from '@docusaurus/Head';
import Link from '@docusaurus/Link';
import {Redirect, useLocation} from '@docusaurus/router';

const overview = '/security-engineering/#系统允许查谁有权查';
const risks = '/attack-techniques/#搜索与身份冒用';
const riskSections = ['身份关联', '风险判断', '扫号', '真人头像', '搜索取舍'];

export default function SoftwareEngineeringRedirect(): ReactNode {
  const {hash, search} = useLocation();
  const section = hash.slice(1);
  const matches = (name: string) => section === name || section === encodeURIComponent(name);
  const target = riskSections.some(matches) ? risks
    : matches('日志与排障') ? '/cyber-incidents/#调查证据' : overview;
  return (
    <>
      <Head>
        <title>业务规则与系统实现 · 页面已迁移</title>
        <meta name="robots" content="noindex, follow" />
      </Head>
      <Redirect to={target.replace('#', `${search}#`)} />
      <main><Link to={overview}>前往《高等级安全体系》</Link> · <Link to={risks}>前往《安全威胁与攻击技术》</Link></main>
    </>
  );
}
