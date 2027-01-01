import {collectReferencePages} from './rehypeComplianceReferences';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import type {Plugin} from '@docusaurus/types';

export default function pagePerformancePlugin(): Plugin {
  return {
    name: 'page-performance',
    configureWebpack(config, isServer) {
      if (process.env.NODE_ENV !== 'production') return;
      // Rspack can reuse transformed dependency modules even when a local loader changes.
      const cache = config.experiments?.cache as {version?: string} | undefined;
      if (cache?.version) {
        const hash = createHash('sha256');
        for (const file of ['lazy_routes_loader.cjs', 'link_intent_loader.cjs', 'search_worker_loader.cjs', 'markdown_dependencies_loader.cjs', 'inline_png_loader.cjs']) {
          hash.update(readFileSync(path.resolve(__dirname, '../scripts', file)));
        }
        if (process.env.FEEI_SPLIT_BUILD === 'true') {
          hash.update(readFileSync(path.resolve(__dirname, '../scripts/split_compiler.cjs')));
        }
        hash.update(JSON.stringify(collectReferencePages()));
        cache.version += '-' + hash.digest('hex').slice(0, 12);
      }
      // Keep KaTeX font variants out of the render-blocking stylesheet.
      for (const rule of config.module?.rules ?? []) {
        if (!rule || typeof rule !== 'object' || !(rule.test instanceof RegExp) ||
            !rule.test.test('font.woff2') || !Array.isArray(rule.use)) continue;
        for (const loader of rule.use) {
          if (loader && typeof loader === 'object' && loader.loader?.includes('url-loader') &&
              typeof loader.options === 'object') loader.options.limit = 0;
        }
      }
      const markdownRule = {
        test: /\.mdx?$/,
        include: path.resolve(__dirname, '../docs'),
        enforce: 'pre' as const,
        use: [path.resolve(__dirname, '../scripts/markdown_dependencies_loader.cjs')],
      };
      const imageRule = {
        test: /\.mdx?$/,
        include: path.resolve(__dirname, '../docs'),
        enforce: 'post' as const,
        use: [{loader: path.resolve(__dirname, '../scripts/inline_png_loader.cjs'), options: {isServer}}],
      };
      if (isServer) return {module: {rules: [markdownRule, imageRule]}};
      return {
        module: {
          rules: [markdownRule, imageRule, {
            test: /[\\/]\.docusaurus[\\/](?:routes|registry)\.js$/,
            enforce: 'pre',
            use: [path.resolve(__dirname, '../scripts/lazy_routes_loader.cjs')],
          }, {
            test: /[\\/]@docusaurus[\\/]core[\\/]lib[\\/]client[\\/]exports[\\/]Link\.js$/,
            enforce: 'pre',
            use: [path.resolve(__dirname, '../scripts/link_intent_loader.cjs')],
          }],
        },
        optimization: {
          splitChunks: {
            cacheGroups: {
              framework: {
                test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler|@chakra-ui|@ark-ui|@zag-js|@emotion)[\\/]/,
                chunks: 'initial',
                name: 'framework',
                priority: 45,
                enforce: true,
              },
              dashboards: {
                type: 'css/mini-extract',
                test: /[\\/]components[\\/][^/\\]*(?:Dashboard|Charts|Heatmap|FootprintMap|AssetsTrend|ThreatExplorer|ComplianceKnowledge|MusicLibrary)[\\/]/,
                chunks: 'async',
                priority: 60,
                enforce: true,
                name: false,
              },
            },
          },
        },
      };
    },
  };
}
