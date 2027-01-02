import {securityChapters} from './securityChapters';
import {getDocIcon} from '../src/utils/docIcons';

type SidebarItemWithProps = {
  type: string;
  id?: string;
  href?: string;
  className?: string;
  items?: SidebarItemWithProps[];
  customProps?: Record<string, unknown>;
  collapsible?: boolean;
  collapsed?: boolean;
  label?: string;
  link?: {type?: string; id?: string};
};

type LoadedDocWithFrontMatter = {
  id: string;
  source?: string;
  title?: string;
  frontMatter?: Record<string, unknown>;
};

const CATEGORY_ICONS: Record<string, string> = {
  职业选择: 'target-icon',
  行业专项: 'gear-icon',
  通用人工智能: 'bulb-svg',
  AI基础认知: 'bulb-svg',
  年度总结: 'history-circle-icon',
};

const DEFENSE_GROUPS = [
  {label: '身份与权限', slugs: ['/password-security', '/gugu', '/ai-agent-tool-security', '/agent-authorization-revocation', '/agent-authorization-outage', '/access-revocation', '/agent-tool-change-approval']},
  {label: '应用与接口', slugs: ['/api-security', '/encrypted-resource-id', '/aop-security', '/llm-application-security', '/ai-model-alignment-output-security', '/proxy-client-identity', '/security-failure-modes']},
  {label: '数据与凭据', slugs: ['/ai-data-knowledge-security', '/ai-privacy-confidentiality', '/ai-crown-jewels-infrastructure-security', '/ai-model-supply-chain-security', '/tenant-data-isolation', '/mcp-per-call-data-isolation']},
  {label: '终端与办公', slugs: ['/office-security', '/email-security', '/redefining-payment-security-in-the-ai-era']},
];

const SOFTWARE_TOOLS = new Set([
  '/autossh', '/ios-device-automation-control', '/install-windows-on-macos',
  '/remotely-control-the-home-computer', '/work-efficiency', '/how-modern-browsers-work',
]);

function getDailyRecordSidebarLabel(doc?: LoadedDocWithFrontMatter): string | undefined {
  const slug = doc?.frontMatter?.slug;
  if (typeof slug !== 'string' || !/^\/\d{4}-\d{2}-\d{2}\/?$/.test(slug)) return undefined;

  const date = slug.replace(/^\//, '').replace(/\/$/, '');
  const title = typeof doc?.title === 'string' ? doc.title.trim() : '';
  return title ? `${date.slice(5)} · ${title}` : undefined;
}

function getDocSidebarBadge(
  doc?: LoadedDocWithFrontMatter,
): {text: string; color: string} | undefined {
  const badge = doc?.frontMatter?.sidebar_badge;
  if (!badge || typeof badge !== 'object') return undefined;

  const text = (badge as Record<string, unknown>).text;
  const color = (badge as Record<string, unknown>).color;
  if (typeof text !== 'string' || !text.trim()) return undefined;

  return {
    text: text.trim(),
    color: typeof color === 'string' && color.trim() ? color.trim() : 'info',
  };
}

export function attachDocFrontMatterToSidebar<
  Item extends SidebarItemWithProps,
  Doc extends LoadedDocWithFrontMatter,
>(items: Item[], docs: Doc[]): Item[] {
  const docsById = new Map(docs.map((doc) => [doc.id, doc]));
  const hiddenSlugs = new Set([
    '/health-data', '/index-data', '/stock-data', '/hk-ipo-data',
    '/my-journey-in-cybersecurity', '/ai-system-security', '/ai-for-security',
    '/security-principles', '/security-incidents', '/security-incident-analysis-examples', '/data-breach-list',
  ]);

  const docSlug = (item: SidebarItemWithProps): string | undefined => {
    const id = item.type === 'doc' ? item.id : item.link?.type === 'doc' ? item.link.id : undefined;
    const slug = id ? docsById.get(id)?.frontMatter?.slug : undefined;
    return typeof slug === 'string' ? slug : undefined;
  };

  function groupDefenseArticles(children: SidebarItemWithProps[]): SidebarItemWithProps[] {
    const articles: SidebarItemWithProps[] = [];
    const seen = new Set<string>();
    function collect(item: SidebarItemWithProps) {
      if (item.type === 'category') {
        if (item.link?.type === 'doc' && item.link.id) {
          const doc = docsById.get(item.link.id);
          collect({type: 'doc', id: item.link.id, label: String(doc?.frontMatter?.sidebar_label ?? doc?.title ?? item.label)});
        }
        item.items?.forEach(collect);
      } else if (includeInSidebar(item) && (!item.id || !seen.has(item.id))) {
        articles.push(item);
        if (item.id) seen.add(item.id);
      }
    }
    children.forEach(collect);
    const bySlug = new Map(articles.map((item) => [docSlug(item), item]));
    const assigned = new Set<SidebarItemWithProps>();
    const groups = DEFENSE_GROUPS.flatMap(({label, slugs}) => {
      const items = slugs.flatMap((slug) => {
        const article = bySlug.get(slug);
        if (!article) return [];
        assigned.add(article);
        return [article];
      });
      return items.length ? [{
        type: 'category', label, collapsible: true, collapsed: true,
        items,
      }] : [];
    });
    return [
      ...groups,
      ...articles.filter((article) => !assigned.has(article)),
    ];
  }

  function orderSecurityChapters(roots: SidebarItemWithProps[]): SidebarItemWithProps[] {
    const take = (items: SidebarItemWithProps[], slug: string) => {
      const index = items.findIndex((item) => docSlug(item) === slug);
      if (index < 0) throw new Error(`安全导航缺少入口 ${slug}`);
      const [item] = items.splice(index, 1);
      return item.type === 'category' ? {...item, items: [...(item.items ?? [])]} : item;
    };
    const group = (label: string, items: SidebarItemWithProps[], landing?: SidebarItemWithProps): SidebarItemWithProps => ({
      type: 'category', label, collapsible: true, collapsed: true, items,
      ...(landing ? {link: {type: 'doc', id: landing.id}} : {}),
    });
    const remaining = [...roots];
    const overview = take(remaining, '/security-engineering');
    const aiDefense = take(remaining, '/enterprise-ai-defense');
    const threats = take(remaining, '/security-threats');
    const threatItems = threats.items ?? [];
    const incidents = take(threatItems, '/cyber-incidents');
    const attacks = take(threatItems, '/attack-techniques');
    attacks.items = [{type: 'doc', id: threats.link?.id, label: '安全威胁与风险判断'}, ...threatItems, ...(attacks.items ?? [])];

    // Keep historical URLs while placing validation reports beside their technical topics.
    const cases = [
      {topic: '/sql-injection', slugs: ['/cms-file-upload', '/platform-sqli', '/website-builder-sqli', '/ssrf-getshell']},
      {topic: '/github-security', slugs: ['/github-leak-getshell', '/site-getshell']},
    ];
    for (const {topic, slugs} of cases) {
      const index = attacks.items.findIndex(item => item.items?.some(child => docSlug(child) === topic));
      if (index < 0) throw new Error(`安全导航缺少技术分组 ${topic}`);
      const category = attacks.items[index];
      const reports = slugs.map(slug => take(incidents.items ?? [], slug));
      attacks.items[index] = {...category, label: topic === '/sql-injection' ? 'Web 与服务端' : category.label, items: [...(category.items ?? []), group('漏洞案例分析', reports)]};
    }

    const organization = take(remaining, '/security-organization');
    const governance = organization.items ?? [];
    const talent = take(governance, '/security-talent');
    organization.items = [
      take(governance, '/security-responsibilities'),
      take(governance, '/security-processes'),
      take(governance, '/security-planning'),
      group('人才与团队', [take(governance, '/sig')], talent),
      take(governance, '/ai-risk-governance'),
      ...governance,
    ];

    const abilities = take(remaining, '/security-system');
    const framework = take(abilities.items ?? [], '/security-framework');
    const paradigms = take(framework.items ?? [], '/security-paradigms');
    const research = {
      type: 'category', label: 'AI 安全专题', collapsed: true, collapsible: true,
      items: [{...take(remaining, '/ai-security'), label: 'AI 安全专题导读'}, aiDefense],
    };
    const design = {
      type: 'category', collapsible: true, collapsed: true,
      link: {type: 'doc', id: take(remaining, '/security-design').id},
      items: [
        take(remaining, '/security-goals'),
        take(remaining, '/threat-modeling'),
        {...paradigms, label: '安全范式', collapsed: true},
        {...framework, label: '安全框架'},
        take(remaining, '/security-architecture'),
      ],
    };
    const topics = abilities.items ?? [];
    const risk = take(topics, '/security-risk-discovery');
    const defense = take(topics, '/security-defense');
    const assetOverview = take(topics, '/security-assets');
    const riskArticles = risk.items ?? [];
    const assetManagement = take(riskArticles, '/security-asset-discovery');
    risk.items = [
      group('增量风险与默认安全', [
        {...take(riskArticles, '/devsec-checklist'), label: '研发安全检查项'},
        take(riskArticles, '/cobra'),
      ]),
      group('存量风险与持续安全', [
        {...take(riskArticles, '/gsil'), label: 'GitHub 敏感信息泄漏监控'},
        take(riskArticles, '/github-sensitive-data-response'),
      ]),
      group('通用方法与实践', [take(riskArticles, '/vuln-discovery'), ...riskArticles]),
    ];
    const compliance = take(topics, '/cybersecurity-laws');
    const materials = compliance.items ?? [];
    const indexes = [take(materials, '/cybersecurity-legal-reference'), take(materials, '/compliance-standard-source-index')];
    const certification = take(materials, '/cybersecurity-certification-assessment-qualification');
    const enforcement = take(materials, '/security-compliance-enforcement-cases');
    compliance.items = [
      group('法规与标准', materials), {...certification, label: '认证与测评'},
      {...enforcement, label: '处罚案例库'}, group('法规与标准索引', indexes),
    ];
    const response = ['/security-monitoring-validation', '/ai-security-monitoring-response', '/cyber-recovery']
      .map(slug => take(defense.items ?? [], slug));
    abilities.items = [
      group('安全资产画像', [assetManagement], assetOverview),
      take(topics, '/security-intelligence'),
      {...risk, label: '风险发现与治理'},
      {...defense, label: '可信纵深防御'},
      group('威胁感知与响应', response, take(topics, '/security-response')),
      take(topics, '/security-drill'),
      {...compliance, label: '安全合规'},
      take(remaining, '/security-effectiveness'),
      ...topics,
    ];
    remaining.push(incidents, attacks, design, organization, abilities);
    const chapters = securityChapters.map(({slug, label}) => {
      const item = take(remaining, slug);
      return item.type === 'category' ? {...item, label, collapsed: true} : {...item, label};
    });
    return [overview, ...chapters, research, ...remaining];
  }

  function groupSoftwareTools(children: SidebarItemWithProps[]): SidebarItemWithProps[] {
    const tools = children.filter((child) => SOFTWARE_TOOLS.has(docSlug(child) ?? ''));
    if (!tools.length) return children;
    return [
      ...children.filter((child) => !tools.includes(child)),
      {
        type: 'category', label: '开发与实用工具', collapsible: true, collapsed: true,
        items: tools,
      },
    ];
  }

  function includeInSidebar(item: SidebarItemWithProps): boolean {
    return item.type !== 'doc' || !item.id || !hiddenSlugs.has(String(docsById.get(item.id)?.frontMatter?.slug));
  }

  function applyDocFields(
    item: SidebarItemWithProps,
    docId: string,
  ): Record<string, unknown> {
    const doc = docsById.get(docId);
    const icon = getDocIcon(doc?.frontMatter);
    const sidebarBadge = getDocSidebarBadge(doc);
    const fields: Record<string, unknown> = {...item.customProps};
    if (icon) fields.icon = icon;
    if (sidebarBadge) fields.sidebar_badge = sidebarBadge;
    return fields;
  }

  function getCategoryIcon(item: SidebarItemWithProps): string {
    const configuredIcon = item.customProps?.icon;
    if (typeof configuredIcon === 'string' && configuredIcon.trim()) return configuredIcon.trim();

    const normalizeLabel = (label: string) => label.replace(/^\d+[-_]/, '').replace(/\s+/g, '').toLowerCase();
    const label = normalizeLabel(item.label ?? '');
    const indexItem = item.items?.find((child) => {
      if (child.type !== 'doc' || !child.id) return false;
      const doc = docsById.get(child.id);
      return [doc?.title, doc?.frontMatter?.sidebar_label, child.label, child.id.split('/').at(-1)]
        .some((title) => typeof title === 'string' && normalizeLabel(title) === label);
    });
    const docId = item.link?.type === 'doc' ? item.link.id : indexItem?.id;
    const icon = docId ? getDocIcon(docsById.get(docId)?.frontMatter) : undefined;
    if (icon) return icon;
    if (/^(?:\d{4}|[一二三四五六七八九十]+月)$/.test(label)) return 'history-circle-icon';
    return CATEGORY_ICONS[item.label ?? ''] ?? 'layers-icon';
  }

  const MONTH_ORDER: Record<string, number> = {
    一月: 1,
    二月: 2,
    三月: 3,
    四月: 4,
    五月: 5,
    六月: 6,
    七月: 7,
    八月: 8,
    九月: 9,
    十月: 10,
    十一月: 11,
    十二月: 12,
  };

  function sortMonthCategories(items: SidebarItemWithProps[]): SidebarItemWithProps[] {
    const monthPositions = items
      .filter((item) => item.type === 'category' && typeof item.label === 'string' && MONTH_ORDER[item.label.trim()]);

    if (monthPositions.length < 2) return items;

    const sortedMonths = monthPositions
      .sort((left, right) => MONTH_ORDER[String(left.label).trim()] - MONTH_ORDER[String(right.label).trim()]);

    let monthIndex = 0;
    return items.map((item) => {
      const isMonth = item.type === 'category'
        && typeof item.label === 'string'
        && MONTH_ORDER[item.label.trim()];
      return isMonth ? sortedMonths[monthIndex++] : item;
    });
  }

  function visit(item: SidebarItemWithProps, depth: number): SidebarItemWithProps {
    const nextItem = {...item};

    if (item.type === 'doc' && item.id) {
      nextItem.customProps = applyDocFields(item, item.id);
      const dailyRecordLabel = getDailyRecordSidebarLabel(docsById.get(item.id));
      if (dailyRecordLabel) nextItem.label = dailyRecordLabel;
    }

    if (item.type === 'category') {
      if (typeof item.collapsed === 'undefined') nextItem.collapsed = depth > 0;

      const originalChildren = (item.items ?? []).filter(includeInSidebar);

      // A folder that only wraps a single index document is file organization,
      // not information architecture. Render it as a normal article instead of
      // "category → overview".
      if (item.link?.type === 'doc' && item.link.id && originalChildren.length === 0) {
        const linkedDoc = docsById.get(item.link.id);
        return visit({
          type: 'doc',
          id: item.link.id,
          label: linkedDoc?.title ?? item.label,
          customProps: item.customProps,
        }, depth);
      }

      let children = docSlug(item) === '/security-defense'
        ? groupDefenseArticles(originalChildren)
        : item.label === '技术资料' ? groupSoftwareTools(originalChildren) : originalChildren;

      if (item.link?.type === 'doc' && item.link.id) {
        nextItem.customProps = applyDocFields(item, item.link.id);
        const doc = docsById.get(item.link.id);
        const articleLabel = doc?.frontMatter?.sidebar_label ?? doc?.title;
        if (typeof articleLabel === 'string' && articleLabel !== item.label) {
          nextItem.customProps.articleLabel = articleLabel;
        }
        children = children.filter((child) => child.type !== 'doc' || child.id !== item.link?.id);
      }

      nextItem.customProps = {...nextItem.customProps, icon: getCategoryIcon(item)};

      // Keep explicitly configured category index documents as navigation targets.
      if (item.link?.type !== 'doc') delete nextItem.link;

      nextItem.items = sortMonthCategories(children.map((child) => visit(child, depth + 1)));
    }

    return nextItem;
  }

  const visibleItems = items.filter(includeInSidebar);
  const orderedItems = visibleItems.some((item) => docSlug(item) === '/security-engineering')
    ? orderSecurityChapters(visibleItems)
    : visibleItems;
  return orderedItems.map((item) => visit(item, 0) as Item);
}
