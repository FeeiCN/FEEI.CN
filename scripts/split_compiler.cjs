// Docusaurus 3.10.2 constructs both configs. Compile just one per process so
// Rspack releases its native memory before the next phase starts.
const {isMainThread} = require('node:worker_threads');

function selectCompiler(configs, part) {
  if (configs.map(config => config.name).join(',') !== 'client,server') {
    throw new Error('Unexpected Docusaurus compiler list');
  }
  const config = configs.find(item => item.name === part);
  if (!config?.cache || config.experiments?.cache?.type !== 'persistent') {
    throw new Error('Expected persistent Rspack cache for ' + part);
  }
  return config;
}

if (isMainThread && process.env.FEEI_COMPILER && process.argv[1]?.includes('docusaurus')) {
  if (require('@docusaurus/core/package.json').version !== '3.10.2') {
    throw new Error('Unsupported Docusaurus split build version');
  }
  const api = require('@docusaurus/bundler/lib/compiler.js');
  const compile = api.compile;
  api.compile = args => compile({...args, configs: [selectCompiler(args.configs, process.env.FEEI_COMPILER)]});
}
module.exports = {selectCompiler};
