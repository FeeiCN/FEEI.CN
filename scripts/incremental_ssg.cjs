// Opt-in adapter for the Docusaurus 3.10.2 build executor. Bundling, postBuild
// and link validation still run with the complete site graph.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {isMainThread} = require('node:worker_threads');
const renderCache = require('./render_cache.cjs');
const {originalHtml} = require('./reading_styles.cjs');

const digest = value => createHash('sha256').update(value).digest('hex');
const hash = value => digest(JSON.stringify(value));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const git = (...args) => execFileSync('git', args, {encoding: 'utf8'}).trim();
const key = route => route.replace(/\/$/, '');
const log = message => console.log('[incremental-ssg] ' + message);

function htmlFile(root, route) {
  if (!/^\/[a-zA-Z0-9_./-]+$/.test(route) || route.split('/').includes('..') || /\.html?$/.test(route)) return null;
  return path.join(root, route, 'index.html');
}

function entryFiles(manifest) {
  const {getBundles} = require('react-loadable-ssr-addon-v5-slorber');
  const {js, css} = getBundles(manifest, manifest.entrypoints);
  return [...css, ...js].map(asset => '/' + asset.file);
}

function rebase(html, oldFiles, newFiles) {
  const names = files => files.map(file => file.replace(/\.[\da-f]{8}\./, '.'));
  if (!oldFiles.length || hash(names(oldFiles)) !== hash(names(newFiles))) return null;
  const refs = [...html.matchAll(/(?:href|src)=["']?(\/assets\/(?:js|css)\/[^ "'<>]+\.(?:css|js))(?=["' >])/g)];
  if (hash(refs.map(match => match[1])) !== hash(oldFiles)) return null;
  return html.replace(/((?:href|src)=["']?)(\/assets\/(?:js|css)\/[^ "'<>]+\.(?:css|js))(?=["' >])/g,
    (_, attr, file) => attr + newFiles[oldFiles.indexOf(file)]);
}

function fingerprints(props) {
  const version = props.plugins.find(p => p.name === 'docusaurus-plugin-content-docs')
    .content.loadedVersions.find(v => v.isLast);
  const sidebar = Object.fromEntries(Object.entries(version.sidebars).map(([id, items]) => [id, hash(items)]));
  const revisions = read(path.join(props.generatedFilesDir, 'home-records-plugin/default/revisions.json'));
  const diary = digest(fs.readFileSync(path.join(props.generatedFilesDir, 'home-records-plugin/default/diary.json')));
  const pages = {};
  for (const doc of version.docs) {
    if (!doc.source.endsWith('.md') || !htmlFile(props.outDir, doc.permalink)) continue;
    const filePath = path.resolve(props.siteDir, doc.source.replace(/^@site\//, ''));
    const fileContent = fs.readFileSync(filePath, 'utf8');
    const expanded = props.siteConfig.markdown.preprocessor({filePath, fileContent});
    pages[key(doc.permalink)] = hash([doc, revisions[doc.permalink], expanded, sidebar[doc.sidebar],
      /^\/\d{4}-\d{2}-\d{2}\/?$/.test(doc.permalink) ? diary : null]);
  }
  return pages;
}

function previousState(file, previous, shared) {
  if (!previous || process.env.RESET_RSPACK_CACHE === 'true' || !fs.existsSync(file)) return null;
  const state = read(file);
  if (state.version !== 1 || state.shared !== shared || state.head !== path.basename(previous) ||
      !/^[a-f0-9]{40}$/.test(state.head)) return null;
  // MDX routes always render. Unchanged Markdown pages still require matching dependencies.
  const changes = git('diff', '--no-renames', '--name-only', '-z', state.head, 'HEAD', '--').split('\0').filter(Boolean);
  const independent = new Set(fs.readFileSync(path.join(__dirname, 'build_independent.txt'), 'utf8').split(/\r?\n/));
  if (changes.some(name => !independent.has(name) && !/^docs\/.+\.mdx?$/.test(name) && !name.startsWith('static/data/'))) return null;
  return state;
}

function restore({previous, outDir, routes, pages, entries, state}) {
  const reused = {};
  if (!state) return reused;
  for (const route of routes) {
    const id = pages[key(route)];
    const old = state.records[route];
    if (!id || old?.id !== id || !old.data?.metadata || hash(old.data) !== old.dataHash) continue;
    const source = htmlFile(previous, route);
    if (!source || !fs.existsSync(source)) continue;
    const html = originalHtml(fs.readFileSync(source, 'utf8'));
    if (digest(html) !== old.htmlHash) continue;
    const updated = rebase(html, state.entries, entries);
    if (!updated) continue;
    const target = htmlFile(outDir, route);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(target, updated);
    reused[route] = old.data;
  }
  return reused;
}

async function restorePages(args) {
  const {previous, outDir, routes, pages, entries, state} = args;
  if (!state || process.env.FEEI_PAGE_WORKERS !== 'true') return restore(args);
  const selected = routes.filter(route => pages[key(route)] && state.records[route]?.id === pages[key(route)]);
  const groups = await require('./page_workers.cjs').runGroups(selected, group => ({
    previous, outDir, entries, routes: group,
    pages: Object.fromEntries(group.map(route => [key(route), pages[key(route)]])),
    state: {entries: state.entries, records: Object.fromEntries(group.map(route => [route, state.records[route]]))},
  }));
  return Object.fromEntries(groups.flat().map(route => [route, state.records[route].data]));
}

async function incremental(run, args) {
  const {props, clientManifestPath} = args;
  const {routesPaths: routes, outDir, siteConfig} = props;
  const file = process.env.FEEI_SSG_STATE;
  const previous = process.env.FEEI_SSG_PREVIOUS;
  let pages, entries, shared, head, reused;
  try {
    if (siteConfig.baseUrl !== '/' || siteConfig.trailingSlash === false || args.router === 'hash') return run(args);
    head = git('rev-parse', 'HEAD');
    pages = fingerprints(props);
    entries = entryFiles(read(clientManifestPath));
    shared = hash([new Date().getFullYear(), siteConfig.trailingSlash, props.headTags, props.preBodyTags, props.postBodyTags,
      read(path.join(props.generatedFilesDir, 'globalData.json')),
      read(path.join(props.generatedFilesDir, 'home-records-plugin/default/references.json'))]);
    const state = previousState(file, previous, shared);
    reused = await restorePages({previous, outDir, routes, pages, entries, state});
  } catch (error) {
    log('Full render: ' + error.message);
    return run(args);
  }
  const selected = routes.filter(route => !Object.hasOwn(reused, route));
  log(`render=${selected.length} reuse=${routes.length - selected.length} total=${routes.length}`);
  const pipeline = renderCache.start(selected);
  const result = await run({...args, props: {...props, routesPaths: selected}});
  if (pipeline) require('./reading_styles.cjs').markProcessed(outDir, pipeline.finish());
  const collectedData = {};
  for (const route of routes) {
    const data = reused[route] ?? result.collectedData[route];
    if (!data) throw new Error('Missing SSG metadata for ' + route);
    collectedData[route] = data;
  }
  try {
    const records = {};
    for (const [route, data] of Object.entries(collectedData)) {
      const id = pages[key(route)];
      if (!id) continue;
      const htmlHash = pipeline?.digest(route) ?? digest(fs.readFileSync(htmlFile(outDir, route)));
      records[route] = {id, data, dataHash: hash(data), htmlHash};
    }
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({version: 1, head, shared, entries, records}), {mode: 0o600});
    fs.renameSync(temp, file);
  } catch (error) {
    log('Cannot save state: ' + error.message);
  }
  return {...result, collectedData};
}

if (process.env.FEEI_PAGE_WORKERS === 'true' && process.env.FEEI_SPLIT_BUILD === 'true' &&
    process.env.FEEI_SSG_STATE && process.env.RESET_RSPACK_CACHE !== 'true' &&
    process.env.FEEI_RENDER_CACHE !== 'false' && process.env.SKIP_HTML_MINIFICATION !== 'true' &&
    (!isMainThread || process.argv[1]?.includes('docusaurus'))) {
  try { renderCache.install(); } catch (error) { log('Render cache disabled: ' + error.message); }
}

if (isMainThread && process.env.FEEI_SSG_STATE && process.argv[1]?.includes('docusaurus')) {
  try {
    if (require('@docusaurus/core/package.json').version !== '3.10.2') throw new Error('Unsupported Docusaurus version');
    const executor = require('@docusaurus/core/lib/ssg/ssgExecutor.js');
    const original = executor.executeSSG;
    if (typeof original !== 'function') throw new Error('Unsupported SSG executor');
    executor.executeSSG = args => incremental(original, args);
  } catch (error) {
    log('Full render: ' + error.message);
  }
}
module.exports = {htmlFile, rebase, restore, restorePages, previousState, fingerprints};
