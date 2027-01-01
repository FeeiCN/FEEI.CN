// Only the browser needs lazy route creation. SSG keeps the full registry for
// react-loadable's manifest, and the mobile navigation still finds its JSON.
module.exports = function lazyRoutes(source) {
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
    setup = 'import {prepareSidebar} from ' + JSON.stringify(version) + ';\n';
  }
  return setup + result + `
function resolveComponent(route, path, hash) {
  const value = ComponentCreator(path, hash);
  if (route.sidebar) {
    const preload = value.preload.bind(value);
    value.preload = () => Promise.all([prepareSidebar(route.sidebar), preload()]).then(([, page]) => page);
  }
  Object.defineProperty(route, 'component', {value, enumerable: true, configurable: true});
  return value;
}
`;
};
