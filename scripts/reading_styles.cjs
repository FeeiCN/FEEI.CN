const {readFile, readdir, writeFile} = require('node:fs/promises');
const path = require('node:path');
const {brotliCompress, constants} = require('node:zlib');
const compress = require('node:util').promisify(brotliCompress);

async function compressPage(html) {
  const params = {
    [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
    [constants.BROTLI_PARAM_QUALITY]: 6,
  };
  return compress(html, {params});
}

const mainSheet = /<link rel=stylesheet href=\/(assets\/css\/styles\.[a-f0-9]{8}\.css) \/>/;
const embedded = /<style data-feei-critical>[^]*?<\/style><link [^>]+><noscript>(<link rel=stylesheet href=\/assets\/css\/styles\.[a-f0-9]{8}\.css \/>)<\/noscript>/;

function originalHtml(html) {
  return html.replace(embedded, '$1').replace(/<link data-feei-formulas rel=stylesheet href=\/assets\/css\/formulas\.[a-f0-9]{8}\.css>/, '');
}

// Keep cascade order, layer declarations and both color schemes. Only discard
// a selector if a required class is absent from the server-rendered page.
function compileStyles(css) {
  const postcss = require('postcss');
  if (/<\/style/i.test(css)) throw new Error('不安全的内联样式');
  function compile(node) {
    if (node.type === 'rule') {
      const text = node.toString();
      const alternatives = node.selectors.map(selector => {
        if (/:(?:is|where|has|not)\(|\\/.test(selector)) return [];
        return Array.from(selector.matchAll(/\.([a-zA-Z_-][\w-]*)/g), match => match[1]);
      });
      return classes => alternatives.some(names => names.every(name => classes.has(name))) ? text : '';
    }
    if (node.type === 'atrule' && node.nodes && ['layer', 'media', 'supports', 'container'].includes(node.name)) {
      const children = node.nodes.map(compile);
      return classes => {
        const body = children.map(render => render(classes)).join('');
        return body ? '@' + node.name + ' ' + node.params + '{' + body + '}' : '';
      };
    }
    const text = node.type === 'comment' || node.name === 'font-face' ? '' :
      node.toString() + (node.type === 'atrule' && !node.nodes ? ';' : '');
    return () => text;
  }
  const rules = postcss.parse(css, {from: undefined}).nodes.map(compile);
  return html => {
    const classes = new Set();
    for (const match of html.matchAll(/\bclass=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/g)) {
      for (const name of (match[1] || match[2] || match[3]).split(/\s+/)) classes.add(name);
    }
    return rules.map(render => render(classes)).join('');
  };
}

function inlineStyles(html, render) {
  if (html.includes('<style data-feei-critical>')) return html;
  return html.replace(mainSheet, (original, file) =>
    '<style data-feei-critical>' + render(html) + '</style>' +
    '<link data-feei-sheet href=/' + file + '>' +
    '<noscript>' + original + '</noscript>');
}

function stylePage(html, route, render, formulaSheet) {
  if (route !== '/' && !html.includes('theme-doc-markdown')) return html;
  let result = inlineStyles(html, render);
  if (/class=["']?katex\b/.test(html) && !html.includes('/assets/css/formulas.')) {
    if (!formulaSheet) throw new Error('公式页面缺少 KaTeX 样式');
    result = result.replace('</head>', '<link data-feei-formulas rel=stylesheet href=/assets/css/' + formulaSheet + '></head>');
  }
  return result;
}

const processed = new Map();
function markProcessed(outDir, done) {
  processed.set(outDir, done);
}

async function optimizeStyles(outDir, routes) {
  const done = processed.get(outDir);
  processed.delete(outDir);
  if (done) {
    routes = routes.filter(route => route.endsWith('/') && !done.has(route));
    if (!routes.length) return;
  }
  if (process.env.FEEI_PAGE_WORKERS !== 'true') return optimizeGroup(outDir, routes);
  // Every group reads the unmodified homepage to locate the stylesheet.
  await require('./page_workers.cjs').runGroups(routes.filter(route => route !== '/'),
    group => ({outDir, routes: group}));
  if (routes.includes('/')) await optimizeGroup(outDir, ['/']);
}

async function optimizeGroup(outDir, routes) {
  const home = await readFile(path.join(outDir, 'index.html'), 'utf8');
  const sheet = originalHtml(home).match(mainSheet)?.[1];
  if (!sheet) throw new Error('未找到主样式表，请检查 Docusaurus 模板');
  const render = compileStyles(await readFile(path.join(outDir, sheet), 'utf8'));
  const formulaSheet = (await readdir(path.join(outDir, 'assets/css'))).find(name => /^formulas\.[a-f0-9]{8}\.css$/.test(name));
  const queue = routes.filter(route => route.startsWith('/') && !route.includes('..') && route.endsWith('/'));
  async function worker() {
    while (queue.length) {
      const route = queue.pop();
      const file = path.join(outDir, route, 'index.html');
      const html = route === '/' ? home : await readFile(file, 'utf8');
      const result = stylePage(html, route, render, formulaSheet);
      if (result !== html) await writeFile(file, result);
      await writeFile(file + '.br', await compressPage(result));
    }
  }
  await Promise.all(Array.from({length: 6}, worker));
}

module.exports = {markProcessed, stylePage, mainSheet, compressPage, compileStyles, inlineStyles, optimizeStyles, optimizeGroup, originalHtml};
