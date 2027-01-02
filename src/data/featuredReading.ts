export const authorPortrait = 'https://feei.cn/media/01-关于/bedb1a4123b25fb9830873cf29e39bda-scaled.webp';

export const featuredReading = [
  {
    id: 'security-journey', to: '/my-journey-in-cybersecurity', category: '个人经历', title: '我的网络安全之路',
    description: '从写工具、报漏洞到带团队做安全，那些做过的事和后来才看清的局限。',
    shareLines: ['我的网络安全之路'], shareSubtitle: '从漏洞研究，走向企业安全建设',
    next: ['/ai-personal-to-org-efficiency', '/life-certainty'],
  },
  {
    id: 'org-ai-efficiency', to: '/ai-personal-to-org-efficiency', category: '组织实践', title: '从个人 AI 提效到组织 AI 提效',
    description: '代码写快了，需求交付为什么没变快？记录流程重塑、团队协作和走过的弯路。',
    shareLines: ['从个人 AI 提效', '到组织 AI 提效'], shareSubtitle: '从代码生成，走向端到端交付与组织协作',
    next: ['/my-journey-in-cybersecurity', '/life-certainty'],
  },
  {
    id: 'life-certainty', to: '/life-certainty', category: '人生实践', title: '创造确定性人生',
    description: '从一句“还行吧”开始，重新检查时间、精力和钱究竟流向了哪里。',
    shareLines: ['创造确定性人生'], shareSubtitle: '把有限的投入，留给真正重要的事',
    next: ['/my-journey-in-cybersecurity', '/ai-personal-to-org-efficiency'],
  },
] as const;

const relatedReading: Record<string, readonly [string, string]> = {
  '/security-design': ['/security-organization', '/security-effectiveness'],
  '/security-organization': ['/security-goals', '/security-effectiveness'],
  '/security-effectiveness': ['/security-goals', '/security-design'],
  '/security-goals': ['/security-design', '/security-organization'],
  '/security-framework': ['/security-design', '/security-effectiveness'],
  '/mcp-per-call-data-isolation': ['/agent-tool-change-approval', '/ai-agent-tool-security'],
  '/agent-tool-change-approval': ['/mcp-per-call-data-isolation', '/ai-agent-tool-security'],
  '/ai-agent-tool-security': ['/agent-tool-change-approval', '/mcp-per-call-data-isolation'],
};

export function nextReadingForPath(path: string) {
  return featuredForPath(path)?.next ?? relatedReading[path.replace(/\/$/, '')];
}

export const readingDestinations: Record<string, {title: string; description: string}> = {
  '/security-organization': {title: '安全组织与治理', description: '付款出现异常时，谁能叫停交易，谁负责决定何时恢复？'},
  '/security-effectiveness': {title: '安全度量与持续改进', description: '对照同一批业务，判断改动有没有减少损失和误拦。'},
  '/security-goals': {title: '安全目标', description: '银行官网不经手交易，为什么也值得重点保障？'},
  '/security-design': {title: '安全体系设计', description: '从一笔付款出发，逐步确定防线、架构和组织分工。'},
  '/agent-tool-change-approval': {title: 'Agent 工具变更后，原来的审批还有效吗', description: '工具更新后，核对原来的授权还能覆盖哪些操作。'},
  '/ai-agent-tool-security': {title: 'Agent 与工具调用安全', description: '沿一次调用检查权限、参数和执行记录。'},
  '/mcp-per-call-data-isolation': {title: 'MCP 工具如何隔离不同调用的数据？', description: '用工资表和发票的例子，检查两次调用会不会共享数据。'},
  ...Object.fromEntries(featuredReading.map((item) => [item.to, {title: item.title, description: item.description}])),
};

export function featuredForPath(path: string) {
  return featuredReading.find((item) => item.to === path.replace(/\/$/, ''));
}

export function shareImageForPath(path: string): string {
  return `https://feei.cn/img/share/${featuredForPath(path)?.id ?? 'feei'}.png`;
}
