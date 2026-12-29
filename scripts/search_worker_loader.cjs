const path = require('node:path');

module.exports = function searchWorkerLoader(source) {
  if (this?.resourcePath?.endsWith('SearchBar.jsx')) {
    // The navbar deliberately hides suggestions. Keep the plugin's input
    // and shortcuts, without starting autocomplete on hover, focus or mount.
    const call = 'loadIndex();';
    if (source.split(call).length !== 4) throw new Error('搜索框初始化接口已变化');
    return source.replaceAll(call, '');
  }
  const reader = path.resolve(__dirname, '../src/utils/loadSearchIndex.mjs');
  const replacements = [
    ['        await this.lowLevelFetchIndexes(baseUrl, searchContext);',
      'await preloadSearchIndex(`${baseUrl}${searchIndexUrl.replace("{dir}", searchContext ? `-${searchContext.replace(/\\//g, "-")}` : "")}`);'],
    ['const json = (await (await fetch(url)).json());', `const json = await loadSearchIndex(url, true);
    const body = json[4]?.terms ? json.pop() : null;`],
    ['zhDictionary: Array.from(zhDictionary),', `zhDictionary: [...zhDictionary, ...(body?.terms ?? []).map(row => row[0]).filter(word => /\\p{Unified_Ideograph}/u.test(word[0]) && !zhDictionary.has(word))],
        body: body && bodyReader(lunr, url, body),`],
    ['const { wrappedIndexes, zhDictionary }', 'const { wrappedIndexes, zhDictionary, body }'],
    ['for (const { documents, index, type } of wrappedIndexes) {',
      `for (const group of body ? [...wrappedIndexes, null] : wrappedIndexes) {
        const {documents, index, type} = group ?? await body.indexes([{term}]);`],
    ['sortSearchResults(results);', 'if (body) await body.hydrate(results, wrappedIndexes[0].documents); sortSearchResults(results);'],
    ['cache.set(cacheKey, promise);', 'cache.set(cacheKey, promise); promise.catch(() => cache.delete(cacheKey));'],
  ];
  for (const [before, after] of replacements) {
    if (source.split(before).length !== 2) throw new Error('搜索插件 Worker 接口已变化，请更新压缩索引适配');
    source = source.replace(before, after);
  }
  return `import {bodyReader, loadSearchIndex, preloadSearchIndex} from ${JSON.stringify(reader)};\n` + source;
};
