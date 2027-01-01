import type {ReactNode} from 'react';
import Head from '@docusaurus/Head';
import {Redirect} from '@docusaurus/router';
import Link from '@docusaurus/Link';

export default function SecurityEventResearchTaskRedirect(): ReactNode {
  const target = '/security-incident-analysis-principles/';
  return (
    <>
      <Head>
        <title>安全事件分析 · 页面已迁移</title>
        <meta name="description" content="安全事件的证据核实、时间线整理与复盘写作要求已移至《安全事件分析》。" />
        <meta name="robots" content="noindex, follow" />
        <link rel="canonical" href="https://feei.cn/security-incident-analysis-principles/" />
      </Head>
      <Redirect to={target} />
      <main><Link to={target}>前往《安全事件分析》</Link></main>
    </>
  );
}
