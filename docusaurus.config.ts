import resumePdfPlugin from './plugins/resumePdfPlugin';
import readingTemplate from './plugins/readingTemplate';
import rehypeDiagrams from './plugins/rehypeDiagrams';
import rehypeShiki from './plugins/rehypeShiki';
import pagePerformancePlugin from './plugins/pagePerformancePlugin';
import {githubCodeTheme} from './config/codeTheme';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import docMtimePlugin from './plugins/docMtimePlugin';
import copyMarkdownPlugin from './plugins/copyMarkdownPlugin';
import fastSearchPlugin from './plugins/fastSearchPlugin';
import homeRecordsPlugin from './plugins/homeRecordsPlugin';
import {expandMarkdownIncludes} from './plugins/markdownIncludes';
import {attachDocFrontMatterToSidebar} from './config/docusaurusSidebar';
import {searchOptions} from './config/search';
import remarkStaticMedia from './plugins/remarkStaticMedia';
import rehypeComplianceReferences from './plugins/rehypeComplianceReferences';
import complianceOntologyPlugin from './plugins/complianceOntologyPlugin';
import developmentMemoryPlugin from './plugins/developmentMemoryPlugin';
import siteShareImagePlugin from './plugins/siteShareImagePlugin';
import {siteShareImagePath, staticAssetUrl} from './src/utils/staticAssets';

const isStrictBuild = process.env.CI_STRICT === 'true';

const config: Config = {
  ssrTemplate: readingTemplate,
  title: '吴飞飞', tagline: '把所有的时间、精力和金钱都投入到长期目标中',
  future: {v4: {removeLegacyPostBuildHeadAttribute: true, useCssCascadeLayers: true, siteStorageNamespacing: true, mdx1CompatDisabledByDefault: true, fasterByDefault: true}, faster: {gitEagerVcs: false, mdxCrossCompilerCache: process.env.FEEI_SPLIT_BUILD !== 'true'}},
  markdown: {format: 'detect', mermaid: true, hooks: {onBrokenMarkdownLinks: isStrictBuild ? 'throw' : 'warn', onBrokenMarkdownImages: isStrictBuild ? 'throw' : 'warn'}, preprocessor: ({filePath, fileContent}) => expandMarkdownIncludes(fileContent, filePath).replace(/https?:\/\/\S+/g, (url) => url.replace(/\*/g, '\\*'))},
  url: 'https://feei.cn', baseUrl: '/', trailingSlash: true, organizationName: 'feeicn', projectName: 'FEEI.CN', onBrokenLinks: isStrictBuild ? 'throw' : 'warn', i18n: {defaultLocale: 'zh-Hans', locales: ['zh-Hans']},
  headTags: [
    {tagName: 'script', attributes: {}, innerHTML: `try {
      for (const side of ['left', 'right']) {
        if (localStorage.getItem('feei:rail:' + side) === 'collapsed')
          document.documentElement.setAttribute('data-collapsed-' + side, '');
      }
    } catch {}`},
    {tagName: 'meta', attributes: {name: 'theme-color', content: '#ffffff'}},
    {tagName: 'link', attributes: {rel: 'icon', href: staticAssetUrl('/img/feei-icon.svg'), type: 'image/svg+xml'}},
  ],
  presets: [['classic', {docs: {routeBasePath: '/', sidebarPath: './sidebars.ts', beforeDefaultRemarkPlugins: [remarkStaticMedia], remarkPlugins: [remarkMath], rehypePlugins: [rehypeKatex, rehypeComplianceReferences, rehypeDiagrams, rehypeShiki], async sidebarItemsGenerator(args) { const items = await args.defaultSidebarItemsGenerator(args); return attachDocFrontMatterToSidebar(items, args.docs); }, editUrl: 'https://github.com/FeeiCN/FEEI.CN/tree/main/'}, blog: false, sitemap: {ignorePatterns: ['/security-event-research-task-prompt{,/}', '/my-playlist{,/}']}, theme: {customCss: [...(process.env.NODE_ENV === 'production' ? [] : [require.resolve('katex/dist/katex.min.css')]), './src/css/custom.css', './src/css/neutral.css', './src/css/reading.css', './src/css/sliding-indicator.css', './src/css/friend-links.css', './src/css/year-records.css', './src/css/contact.css']}} satisfies Preset.Options]],
  themes: ['@docusaurus/theme-mermaid'],
  plugins: [pagePerformancePlugin, docMtimePlugin, copyMarkdownPlugin, homeRecordsPlugin, complianceOntologyPlugin, [fastSearchPlugin, searchOptions], developmentMemoryPlugin, siteShareImagePlugin, resumePdfPlugin], clientModules: ['./src/clientModules/slidingIndicator.ts', './src/clientModules/linkIntent.ts', './src/clientModules/readingPosition.ts', './src/clientModules/readingVitals.ts'],
  themeConfig: {
    docs: {sidebar: {hideable: true, autoCollapseCategories: true}}, image: staticAssetUrl(siteShareImagePath), colorMode: {defaultMode: 'light', disableSwitch: false, respectPrefersColorScheme: true},
    navbar: {hideOnScroll: false, logo: {alt: 'FEEI', src: staticAssetUrl('/img/feei-icon.svg')}, items: [
      {type: 'doc', position: 'left', docId: '网络安全/网络空间安全/README', label: '高等级安全体系', icon: 'shield'},
      {type: 'dropdown', position: 'left', label: '人生系统', icon: 'biceps-flexed', items: [
        {type: 'docSidebar', sidebarId: 'healthHappinessSidebar', label: '健康幸福', icon: 'heart'},
        {type: 'docSidebar', sidebarId: 'careerSuccessSidebar', label: '事业有成', icon: 'rocket'},
        {type: 'docSidebar', sidebarId: 'financeFreedomSidebar', label: '财务自由', icon: 'brand-bags-fm-icon'},
        {type: 'doc', docId: '人生系统/人生丰富/人生厚度', label: '人生丰富', icon: 'compass'},
      ]},
      {type: 'dropdown', position: 'left', label: '关于', icon: 'at-sign-icon', items: [
        {type: 'docSidebar', sidebarId: 'aboutMeSidebar', label: '关于', icon: 'user'},
        {to: '/updates/', label: '自动化动态', icon: 'history-circle-icon'},
        {type: 'docSidebar', sidebarId: 'annualReviewSidebar', label: '年度总结', icon: 'history-circle-icon'},
      ]},
      {type: 'search', position: 'right'},
    ]},
    footer: {copyright: `<span class="footer-copyright">Copyright © 2012–${new Date().getFullYear()} FEEI&nbsp;&nbsp;All Rights Reserved</span><span class="footer-beian"><a class="footer-beian-link" href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">浙ICP备2021009229号</a><span class="footer-beian-dot">·</span><a class="footer-beian-link" href="http://www.beian.gov.cn/portal/registerSystemInfo?recordcode=33011002015586" target="_blank" rel="noopener noreferrer">浙公网安备33011002015586号</a></span>`},
    prism: {
      theme: githubCodeTheme(false),
      darkTheme: githubCodeTheme(true),
      additionalLanguages: ['bash', 'diff', 'powershell', 'haskell'],
    },
  } satisfies Preset.ThemeConfig,
};
export default config;
