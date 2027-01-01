// Only the client uses this loader. The SSG compiler still receives the
// complete Docusaurus data, including descriptions for metadata and cards.
module.exports = function readingVersion(source) {
  const data = JSON.parse(source);
  const version = data.version;
  if (!version?.docsSidebars || !version.docs) return 'export default ' + source;
  const {docs, docsSidebars, ...metadata} = version;
  const name = new URLSearchParams(this.resourceQuery).get('sidebar');
  if (name !== null) {
    if (!Object.hasOwn(docsSidebars, name)) throw new Error('未知侧栏 ' + name);
    const titles = Object.entries(docs).filter(([, doc]) => doc.sidebar === name)
      .map(([id, doc]) => [id, doc.title]);
    return 'export default ' + JSON.stringify({items: docsSidebars[name], titles});
  }

  const imports = Object.keys(docsSidebars).map(key => {
    const path = JSON.stringify('./' + require('node:path').basename(this.resourcePath) + '?sidebar=' + encodeURIComponent(key));
    return JSON.stringify(key) + ': () => import(/* webpackChunkName: "sidebar-' + key.replace(/\W/g, '') + '" */ ' + path + ')';
  });
  return `
const version = {...${JSON.stringify(metadata)}, docs: {}, docsSidebars: {}};
const loaders = {${imports.join(',')}};
export function prepareSidebar(name) {
  if (!name || version.docsSidebars[name]) return;
  return loaders[name]().then(({default: {items, titles}}) => {
    version.docsSidebars[name] = items;
    for (const [id, title] of titles) version.docs[id] = {id, title, sidebar: name};
  });
}
export function loadNavigation() {
  return Promise.all(Object.keys(loaders).map(prepareSidebar));
}
export default {version};
`;
};
