import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import createJiti from 'jiti';

const jiti = createJiti(import.meta.url);
const siteDir = path.resolve(import.meta.dirname, '..');
const {getDocIcon, hideRepeatedSidebarIcons} = jiti(path.join(siteDir, 'src/utils/docIcons.ts'));
const {attachDocFrontMatterToSidebar} = jiti(path.join(siteDir, 'config/docusaurusSidebar.ts'));
const {sidebarLabel} = jiti(path.join(siteDir, 'src/utils/sidebarLabel.ts'));
const {countArticles} = jiti(path.join(siteDir, 'src/utils/countArticles.ts'));

test('navigation labels preserve ordinary titles and separate only leading standard identifiers', () => {
  for (const title of ['软件工程', '如何阅读 GB/T 20984-2022', '2026 年度总结', '个人信息保护法']) {
    assert.deepEqual(sidebarLabel(title), {name: title});
  }
  assert.deepEqual(sidebarLabel('GB/T 20984-2022 信息安全技术 信息安全风险评估方法'),
    {number: 'GB/T 20984-2022', name: '信息安全风险评估方法'});
  assert.deepEqual(sidebarLabel('GM/T 0133-2024 关键信息基础设施密码应用要求'),
    {number: 'GM/T 0133-2024', name: '关键信息基础设施密码应用要求'});
  assert.deepEqual(sidebarLabel('GB 17859-1999 计算机信息系统 安全保护等级划分准则'),
    {number: 'GB 17859-1999', name: '计算机信息系统 安全保护等级划分准则'});
});

test('configured document icons take precedence over historical defaults', () => {
  assert.equal(getDocIcon({slug: '/2026-10-23', icon: ' book-icon '}), 'book-icon');
  assert.equal(getDocIcon({slug: '/ssrf', icon: 'globe-icon'}), 'globe-icon');
  assert.equal(getDocIcon({slug: '/unknown'}), undefined);
});

test('historical records resolve missing icons and legacy emoji consistently', () => {
  for (const slug of ['/2026-01-01', '/2026-10-23/', '/annual-review/2026', '/annual-review/2026/09']) {
    assert.equal(getDocIcon({slug}), 'history-circle-icon');
  }
  assert.equal(getDocIcon({slug: '/2026-10-09', icon: '🚗'}), 'history-circle-icon');
});

test('articles sharing their category name keep their label without an extra badge', () => {
  for (const label of ['成为专家', '人工智能安全']) {
    const [category] = attachDocFrontMatterToSidebar([{
      type: 'category', label, items: [{type: 'doc', id: 'intro', label}],
    }], [{id: 'intro', title: label}]);
    assert.equal(category.items[0].label, label);
    assert.equal(category.items[0].customProps.sidebar_badge, undefined);
  }
});

test('article counts use document identity and visibility instead of display names', () => {
  const article = (docId, label) => ({type: 'link', docId, href: `/${docId}`, label});
  assert.equal(countArticles([{
    type: 'category', label: '专题', href: '/intro', items: [
      article('intro', '专题'), article('one', '总览'), article('two', '人工智能安全体系'),
      article('one', '另一个入口'), {...article('hidden', '未列出'), unlisted: true},
    ],
  }]), 2);
});

test('categories without links inherit the matching index document icon', () => {
  const items = [{type: 'category', label: '软件工程', items: [{type: 'doc', id: 'software'}]}];
  const docs = [{id: 'software', title: '软件工程', frontMatter: {icon: 'terminal-icon'}}];
  const [category] = attachDocFrontMatterToSidebar(items, docs);
  assert.equal(category.customProps.icon, 'terminal-icon');
  assert.equal(category.items[0].customProps.icon, 'terminal-icon');
  assert.equal(category.items[0].id, 'software');
  assert.equal(items[0].customProps, undefined);
});

test('explicit category icons override linked index icons', () => {
  const items = [{
    type: 'category', label: '工具', customProps: {icon: 'gear-icon'},
    link: {type: 'doc', id: 'tools'}, items: [],
  }];
  const docs = [{id: 'tools', title: '工具', frontMatter: {icon: 'terminal-icon'}}];
  items[0].items.push({type: 'doc', id: 'another'});
  const [category] = attachDocFrontMatterToSidebar(items, docs);
  assert.equal(category.customProps.icon, 'gear-icon');
  assert.equal(category.link.id, 'tools');
  assert.deepEqual(category.items.map(item => item.id), ['another']);
});

test('linked category indexes appear once and preserve the remaining article order', () => {
  const index = {type: 'doc', id: 'annual', label: '年度总结'};
  for (const children of [[{type: 'doc', id: 'december'}, {type: 'doc', id: 'november'}],
    [index, {type: 'doc', id: 'december'}, {type: 'doc', id: 'november'}]]) {
    const [category] = attachDocFrontMatterToSidebar([{
      type: 'category', label: '年度总结', link: {type: 'doc', id: 'annual'}, items: children,
    }], [{id: 'annual', title: '年度总结', frontMatter: {icon: 'history-circle-icon'}}]);
    assert.equal(category.link.id, 'annual');
    assert.equal(category.customProps.icon, 'history-circle-icon');
    assert.deepEqual(category.items.map(item => item.id), ['december', 'november']);
    assert.equal(children.length, children.includes(index) ? 3 : 2);
  }
});

test('linked categories preserve a distinct article label for mobile navigation', () => {
  const input = [{
    type: 'category', label: '网站幕后', link: {type: 'doc', id: 'site'},
    items: [{type: 'doc', id: 'tools'}],
  }];
  for (const [title, sidebar_label, expected] of [
    ['关于FEEI.CN', undefined, '关于FEEI.CN'],
    ['关于FEEI.CN', '网站介绍', '网站介绍'],
    ['网站幕后', undefined, undefined],
  ]) {
    const [category] = attachDocFrontMatterToSidebar(input, [{id: 'site', title, frontMatter: {sidebar_label}}]);
    assert.equal(category.label, '网站幕后');
    assert.equal(category.customProps.articleLabel, expected);
  }
});

test('defense navigation groups actual articles once and retains uncategorized additions', () => {
  const directory = path.join(siteDir, 'docs/01-网络安全/01-网络空间安全/03-安全体系/03-风险防御对抗');
  const docs = readdirSync(directory, {recursive: true}).filter(file => file.endsWith('.md')).map(file => {
    const source = readFileSync(path.join(directory, file), 'utf8');
    return {id: file, title: file, frontMatter: {slug: source.match(/^slug: (.+)$/m)[1]}};
  });
  const index = docs.find(doc => doc.frontMatter.slug === '/security-defense');
  const aiIndex = docs.find(doc => doc.frontMatter.slug === '/ai-system-security');
  const asItem = doc => ({type: 'doc', id: doc.id});
  const extra = {id: 'future-article', frontMatter: {slug: '/future-defense'}};
  const input = [{type: 'category', label: '风险防御对抗', link: {type: 'doc', id: index.id}, items: [
    {type: 'category', label: 'AI 系统安全', link: {type: 'doc', id: aiIndex.id},
      items: docs.filter(doc => doc.id.startsWith('AI系统安全/') && doc !== aiIndex).map(asItem)},
    ...docs.filter(doc => !doc.id.startsWith('AI系统安全/') && doc !== index).map(asItem),
    asItem(extra),
  ]}];
  const before = structuredClone(input);
  const [result] = attachDocFrontMatterToSidebar(input, [...docs, extra]);
  const groups = result.items.filter(item => item.type === 'category');
  assert.deepEqual(groups.map(item => item.label), ['身份与权限', '应用与接口', '数据与凭据', '终端与办公']);
  assert.ok(groups.every(item => !item.link && !item.customProps?.overviewHref));
  assert.deepEqual(groups.slice(0, 3).map(group => group.items.some(item =>
    item.id === docs.find(doc => doc.frontMatter.slug === {
      '身份与权限': '/access-revocation', '应用与接口': '/proxy-client-identity', '数据与凭据': '/tenant-data-isolation',
    }[group.label])?.id)), [true, true, true]);
  assert.equal(result.items.at(-1).id, extra.id);
  const ids = result.items.flatMap(item => item.type === 'category' ? item.items.map(child => child.id) : [item.id]);
  assert.deepEqual([...ids].sort(), [...docs.filter(doc => doc !== index && doc !== aiIndex).map(doc => doc.id), extra.id].sort());
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(input, before);
});

test('cross-topic guides and incident reference collections stay accessible outside the sidebar', () => {
  const hidden = ['/ai-system-security', '/ai-for-security', '/security-incidents', '/security-incident-analysis-examples', '/data-breach-list'];
  const docs = hidden.map((slug, index) => ({id: `reference-${index}`, frontMatter: {slug, displayed_sidebar: 'securityEngineeringSidebar'}}));
  docs.push({id: 'incident', frontMatter: {slug: '/example-incident'}});
  const input = [{type: 'category', label: '案例', items: docs.map(doc => ({type: 'doc', id: doc.id}))}];
  const [category] = attachDocFrontMatterToSidebar(input, docs);
  assert.deepEqual(category.items.map(item => item.id), ['incident']);
  assert.equal(docs.length, 6);
  assert.ok(docs.slice(0, 5).every(doc => doc.frontMatter.displayed_sidebar === 'securityEngineeringSidebar'));
});

test('software tools form one group while existing topics and new articles remain intact', () => {
  const slugs = ['/autossh', '/ios-device-automation-control', '/install-windows-on-macos', '/remotely-control-the-home-computer', '/work-efficiency', '/how-modern-browsers-work'];
  const docs = [
    ...slugs.map((slug, index) => ({id: `tool-${index}`, frontMatter: {slug}})),
    {id: 'future', frontMatter: {slug: '/future-software'}},
  ];
  const topics = ['人工智能', '产品体验'].map(label => ({type: 'category', label, items: []}));
  const input = [{type: 'category', label: '技术资料', items: [
    ...topics, ...docs.map(doc => ({type: 'doc', id: doc.id})),
  ]}];
  const before = structuredClone(input);
  const [category] = attachDocFrontMatterToSidebar(input, docs);
  const tools = category.items.at(-1);
  assert.equal(tools.label, '开发与实用工具');
  assert.equal(tools.customProps?.overviewHref, undefined);
  assert.equal(tools.link, undefined);
  assert.deepEqual(tools.items.map(item => item.id), docs.slice(0, -1).map(doc => doc.id));
  assert.deepEqual(category.items.slice(0, -1).map(item => item.id ?? item.label), ['人工智能', '产品体验', 'future']);
  assert.deepEqual(input, before);
});

test('security chapters follow the reading path and keep each article in one chapter', () => {
  const docs = [];
  function entry(slug, items, label = slug) {
    const id = slug.slice(1);
    docs.push({id, frontMatter: {slug}});
    return items ? {type: 'category', label, link: {type: 'doc', id}, items} : {type: 'doc', id, label};
  }
  const input = [
    entry('/my-journey-in-cybersecurity'), entry('/security-engineering'), entry('/ai-security'),
    entry('/security-threats', [
      entry('/cyber-incidents', [entry('/incident'), entry('/cms-file-upload'), entry('/platform-sqli'),
        entry('/website-builder-sqli'), entry('/ssrf-getshell'), entry('/github-leak-getshell'), entry('/site-getshell')]),
      entry('/attack-techniques', [
        {type: 'category', label: 'Web与服务端', items: [entry('/sql-injection')]},
        {type: 'category', label: '软件供应链与研发基础设施', items: [entry('/github-security')]},
      ]),
    ]),
    entry('/security-organization', [entry('/security-responsibilities'), entry('/security-processes'),
      entry('/security-planning'), entry('/security-talent'), entry('/sig', [entry('/interview')]),
      entry('/ai-risk-governance'), entry('/governance')], '安全组织'),
    entry('/security-system', [
      entry('/cybersecurity-laws', [entry('/law'), entry('/cybersecurity-legal-reference'),
        entry('/compliance-standard-source-index'), entry('/cybersecurity-certification-assessment-qualification'),
        entry('/security-compliance-enforcement-cases')], '安全合法合规'),
      entry('/security-assets'), entry('/security-intelligence', undefined, '安全情报'),
      entry('/security-risk-discovery', [entry('/security-asset-discovery'), entry('/risk'),
        entry('/cobra'), entry('/devsec-checklist'), entry('/github-sensitive-data-response'), entry('/gsil'), entry('/vuln-discovery')]),
      entry('/security-response'),
      entry('/security-defense', [entry('/defense'), entry('/security-monitoring-validation'),
        entry('/ai-security-monitoring-response'), entry('/cyber-recovery')]),
      entry('/security-drill', [entry('/drill')], '安全实战检验'),
      entry('/security-framework', [entry('/security-paradigms', [entry('/principle')]), entry('/framework')]),
    ]),
    {type: 'category', label: '技术资料', items: [entry('/ai'), entry('/autossh')]}, entry('/security-effectiveness', undefined, '安全度量与持续改进'),
    entry('/security-principles'), entry('/security-design'), entry('/threat-modeling'), entry('/security-architecture'), entry('/security-goals'), entry('/enterprise-ai-defense'),
  ];
  const before = structuredClone(input);
  const results = attachDocFrontMatterToSidebar(input, docs);
  const [overview, ...rest] = results;
  assert.equal(overview.id, 'security-engineering');
  const chapters = rest.slice(0, 5);
  assert.deepEqual(chapters.map(item => item.label),
    ['安全事件复盘', '安全威胁与攻击技术', '安全体系设计', '安全组织与治理', '安全能力建设']);
  assert.equal(chapters[0].link.id, 'cyber-incidents');
  assert.deepEqual(chapters[0].items.map(item => item.id), ['incident']);
  assert.equal(chapters[1].items[0].id, 'security-threats');
  const reports = chapters[1].items.slice(1).map(item => item.items.at(-1));
  assert.deepEqual(reports.map(item => [item.label, item.items.length]), [['漏洞案例分析', 4], ['漏洞案例分析', 2]]);
  assert.deepEqual(chapters[2].items.map(item => item.id ?? item.link.id),
    ['security-goals', 'threat-modeling', 'security-paradigms', 'security-framework', 'security-architecture']);
  assert.equal(chapters[3].link.id, 'security-organization');
  assert.deepEqual(chapters[3].items.map(item => item.id ?? item.link.id),
    ['security-responsibilities', 'security-processes', 'security-planning', 'security-talent', 'ai-risk-governance', 'governance']);
  assert.equal(chapters[3].items[3].items[0].link.id, 'sig');
  const abilities = chapters[4].items;
  assert.equal(abilities[0].items[0].id, 'security-asset-discovery');
  assert.deepEqual(abilities[6].items.map(item => item.label), ['法规与标准', '认证与测评', '处罚案例库', '法规与标准索引']);
  assert.deepEqual(abilities.map(item => item.label),
    ['安全资产画像', '安全情报', '风险发现与治理', '可信纵深防御', '威胁感知与响应', '安全实战检验', '安全合规', '安全度量与持续改进']);
  assert.equal(abilities.at(-1).id, 'security-effectiveness');
  assert.deepEqual(abilities[2].items.map(item => [item.label, item.items.map(child => child.id)]), [
    ['增量风险与默认安全', ['devsec-checklist', 'cobra']],
    ['存量风险与持续安全', ['gsil', 'github-sensitive-data-response']],
    ['通用方法与实践', ['vuln-discovery', 'risk']],
  ]);
  assert.equal(abilities[4].link.id, 'security-response');
  assert.deepEqual(abilities[4].items.map(item => item.id),
    ['security-monitoring-validation', 'ai-security-monitoring-response', 'cyber-recovery']);
  assert.deepEqual(rest.slice(5).map(item => item.label), ['AI 安全专题', '技术资料']);
  assert.deepEqual(rest[5].items.map(item => item.id), ['ai-security', 'enterprise-ai-defense']);
  assert.deepEqual(rest[6].items.map(item => item.id ?? item.label), ['ai', '开发与实用工具']);
  const ids = items => items.flatMap(item => item.type === 'category'
    ? [item.link?.id, ...ids(item.items)] : [item.id]).filter(Boolean);
  assert.deepEqual(ids(results).sort(), docs.map(doc => doc.id)
    .filter(id => !['my-journey-in-cybersecurity', 'security-principles'].includes(id)).sort());
  assert.deepEqual(input, before);
});

test('nested categories and documents retain their own icons at every depth', () => {
  const items = [{type: 'category', label: '安全', items: [{
    type: 'category', label: '威胁', items: [{
      type: 'category', label: '利用', link: {type: 'doc', id: 'exploits'},
      items: [{type: 'doc', id: 'ssrf'}],
    }],
  }]}];
  const docs = [
    {id: 'exploits', title: '利用', frontMatter: {icon: 'bug-icon'}},
    {id: 'ssrf', title: 'SSRF', frontMatter: {icon: 'globe-icon'}},
  ];
  const [root] = attachDocFrontMatterToSidebar(items, docs);
  assert.equal(root.customProps.icon, 'layers-icon');
  const category = root.items[0].items[0];
  assert.equal(category.customProps.icon, 'bug-icon');
  assert.equal(category.items.find(item => item.id === 'ssrf').customProps.icon, 'globe-icon');
});

test('year and month groups use historical icons without changing their order', () => {
  const [year] = attachDocFrontMatterToSidebar([{type: 'category', label: '2026', items: [
    {type: 'category', label: '十月', items: [{type: 'doc', id: 'october'}]},
    {type: 'category', label: '九月', items: [{type: 'doc', id: 'september'}]},
  ]}], []);
  assert.equal(year.customProps.icon, 'history-circle-icon');
  assert.deepEqual(year.items.map(item => item.label), ['九月', '十月']);
  assert.ok(year.items.every(item => item.customProps.icon === 'history-circle-icon'));
});

test('known category defaults preserve explicit index document choices', () => {
  const [category] = attachDocFrontMatterToSidebar([{
    type: 'category', label: '通用人工智能', items: [{type: 'doc', id: 'ai'}],
  }], []);
  assert.equal(category.customProps.icon, 'bulb-svg');
  const [withIndex] = attachDocFrontMatterToSidebar([{
    type: 'category', label: '通用人工智能', items: [{type: 'doc', id: 'ai'}],
  }], [{id: 'ai', title: '通用人工智能', frontMatter: {icon: 'book-icon'}}]);
  assert.equal(withIndex.customProps.icon, 'book-icon');
});

test('repeated article icons are hidden while categories and icon metadata remain intact', () => {
  const items = [
    {type: 'category', label: '章节', customProps: {icon: 'book-icon'}},
    {type: 'link', label: '第一章', customProps: {icon: 'book-icon'}},
    {type: 'link', label: '第二章', customProps: {icon: 'book-icon'}},
  ];
  const result = hideRepeatedSidebarIcons(items);
  assert.equal(result[0].customProps.hideSidebarIcon, undefined);
  assert.ok(result.slice(1).every(item => item.customProps.hideSidebarIcon === true));
  assert.ok(result.every(item => item.customProps.icon === 'book-icon'));
  assert.ok(items.every(item => item.customProps.hideSidebarIcon === undefined));
});

test('varied attack icons remain visible even when some articles share an icon', () => {
  const items = ['lock-icon', 'globe-icon', 'lock-icon'].map(icon => ({type: 'link', customProps: {icon}}));
  assert.equal(hideRepeatedSidebarIcons(items), items);
});

test('single articles and incomplete groups keep their configured icons', () => {
  const single = [{type: 'link', customProps: {icon: 'book-icon'}}];
  const incomplete = [...single, {type: 'link'}];
  assert.equal(hideRepeatedSidebarIcons(single), single);
  assert.equal(hideRepeatedSidebarIcons(incomplete), incomplete);
});

test('legacy diary groups suppress repetition without changing heading icons', () => {
  const icon = getDocIcon({slug: '/2026-01-01'});
  const items = [{type: 'link', customProps: {icon}}, {type: 'link', customProps: {icon}}];
  assert.ok(hideRepeatedSidebarIcons(items).every(item => item.customProps.hideSidebarIcon === true));
  assert.equal(getDocIcon({slug: '/2026-01-01'}), 'history-circle-icon');
});
