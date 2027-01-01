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
  return result + `
function resolveComponent(route, path, hash) {
  const value = ComponentCreator(path, hash);
  Object.defineProperty(route, 'component', {value, enumerable: true, configurable: true});
  return value;
}
`;
};
