// Only the browser needs lazy route creation. SSG keeps the full registry for
// react-loadable's manifest, and the mobile navigation still finds its JSON.

// React Router compiles each pattern it tries. Only move an exact document
// past other literal siblings, preserving the priority of dynamic routes.
function prioritizeDocument(routes, pathname) {
  for (const route of routes) {
    if (route.routes) prioritizeDocument(route.routes, pathname);
  }
  const index = routes.findIndex(route => route.path === pathname && route.sidebar);
  if (index < 1 || !routes[index].exact) return;
  const target = pathname.replace(/\/$/, '').toLowerCase();
  for (let i = 0; i <= index; i++) {
    const {exact, path} = routes[i];
    if (!exact || !/^\/[\w./\-\u0080-\uffff]+$/.test(path)) return;
    if (i < index && path.replace(/\/$/, '').toLowerCase() === target) return;
  }
  routes.unshift(...routes.splice(index, 1));
}

module.exports = function lazyRoutes(source) {
  if (this.resourcePath.endsWith('docsUtils.js')) {
    // useDocRootMetadata has already selected the matching document.
    // Preserve a per-page key so route changes still reset the article tree.
    const render = 'const docElement = renderRoutes(docRoutes);';
    if (!source.includes(render) || !source.includes('const currentDocRoute = docRoutes.find(')) {
      throw new Error('请核对 Docusaurus 文档路由渲染逻辑');
    }
    return source.replace(render, 'const docElement = renderRoutes([{...currentDocRoute, key: currentDocRoute.path}]);');
  }
  if (this.resourcePath.endsWith('docsClientUtils.js')) {
    // The navbar also scans every document on every render. Skip impossible
    // ASCII candidates, leaving the final match and non-literal paths to the router.
    const lookup = 'const activeDoc = activeVersion?.docs.find((doc) => !!matchPath(pathname, {';
    if (!source.includes(lookup)) throw new Error('请核对 Docusaurus 当前文档匹配逻辑');
    return source.replace(lookup, String.raw`const slug = pathname.replace(/\/$/, '').toLowerCase();
    const activeDoc = activeVersion?.docs.find((doc) =>
      (!/^\/[a-z0-9_./-]+$/i.test(doc.path) || doc.path.replace(/\/$/, '').toLowerCase() === slug) &&
      !!matchPath(pathname, {`);
  }
  if (this.resourcePath.endsWith('registry.js')) {
    return source.replace(/(\bimport\([^\n]*?\), )"@site\/docs\/[^"\n]+\.mdx?"(, require\.resolveWeak\()/g, '$1""$2');
  }

  const result = source.replace(
    /component: ComponentCreator\(('[^'\n]+'), ('[a-f0-9]+')\)/g,
    'get component() { return resolveComponent(this, $1, $2); }',
  );
  if (result === source) throw new Error('请核对 Docusaurus 路由格式');
  let setup = '';
  if (this.addDependency) {
    const registry = require('node:path').join(require('node:path').dirname(this.resourcePath), 'registry.js');
    this.addDependency(registry);
    const version = require('node:fs').readFileSync(registry, 'utf8')
      .match(/"(@generated\/docusaurus-plugin-content-docs\/default\/p\/index-[a-f0-9]+\.json)"/)?.[1];
    if (!version) throw new Error('请检查 Docusaurus 版本元数据入口');
    setup = 'import {prepareDiary} from "@site/src/theme/DocItem/diary";\n' +
      'import {prepareSidebar} from ' + JSON.stringify(version) + ';\n';
  }
  let routes = result;
  if (result.includes('export default [')) {
    routes = result.replace('export default [', 'const siteRoutes = [') + `
${prioritizeDocument.toString()}
prioritizeDocument(siteRoutes, window.location.pathname);
export default siteRoutes;
`;
  }
  return setup + routes + `
function resolveComponent(route, path, hash) {
  const value = ComponentCreator(path, hash);
  if (route.sidebar) {
    const preload = value.preload.bind(value);
    value.preload = () => Promise.all([prepareSidebar(route.sidebar), preload(), prepareDiary(path)]).then(([, page]) => page);
  }
  Object.defineProperty(route, 'component', {value, enumerable: true, configurable: true});
  return value;
}
`;
};
