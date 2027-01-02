// Private build cache only. A slot holds one generation; the key and payload are
// verified together so racing writers, interrupted writes and stale slots miss.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash, randomUUID} = require('node:crypto');
const {serialize, deserialize} = require('node:v8');
const {isMainThread, getEnvironmentData, setEnvironmentData} = require('node:worker_threads');

const hash = value => createHash('sha256').update(value).digest('hex');
const checksum = (key, data) => createHash('sha256').update(key).update(data).digest();
let warned = false;
function warn(error) {
  if (!warned && error.code !== 'ENOENT') {
    console.log('[render-cache] bypass: ' + (error.code || error.name));
    warned = true;
  }
}

function read(file, key) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size < 32 || stat.size > (path.basename(file) === 'client' ? 256 : 32) * 1024 ** 2) return;
    const bytes = fs.readFileSync(file);
    const data = bytes.subarray(32);
    if (!checksum(key, data).equals(bytes.subarray(0, 32))) return;
    return deserialize(data);
  } catch (error) { warn(error); }
}

function save(file, key, value) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    const data = serialize(value);
    fs.writeFileSync(temp, Buffer.concat([checksum(key, data), data]), {flag: 'wx', mode: 0o600});
    fs.renameSync(temp, file);
  } catch (error) {
    warn(error);
    try { fs.unlinkSync(temp); } catch {}
  }
}

function version() {
  const files = ['package-lock.json', 'package.json', 'docusaurus.config.ts',
    'scripts/render_cache.cjs', 'scripts/reading_styles.cjs', 'scripts/incremental_ssg.cjs'];
  const plugins = execFileSync('git', ['ls-tree', 'HEAD', 'plugins', 'config'], {encoding: 'utf8'});
  return hash(JSON.stringify([plugins, process.versions, process.platform, process.arch,
    ...files.map(file => hash(fs.readFileSync(path.resolve(__dirname, '..', file))))]));
}

// Never substitute runtime chunks: Rspack must rewrite their nested asset hashes.
function clientPlugin({dir, salt, revision}) {
  return {apply(compiler) {
    const stage = compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE;
    const file = path.join(dir, 'client');
    compiler.hooks.thisCompilation.tap('RenderCache', compilation => {
      const next = new Map(), pending = [];
      let build, old;
      compilation.hooks.processAssets.tap({name: 'RenderCacheRead', stage: stage - 1}, () => {
        const start = performance.now();
        build = compilation.fullHash && revision && revision + compilation.fullHash;
        old = read(file, salt);
        const keys = new Map();
        for (const chunk of compilation.chunks) {
          if (chunk.hasRuntime() || !chunk.hash) continue;
          for (const name of chunk.files) {
            if (name.endsWith('.js') && !name.includes('runtime~')) keys.set(name, name + ':' + chunk.hash);
          }
        }
        for (const asset of compilation.getAssets()) {
          const {name, info} = asset;
          const key = keys.get(name);
          if (!key || info.minimized || info.related?.sourceMap) continue;
          const hit = old?.entries instanceof Map && old.entries.get(key);
          let sha;
          // Across different compilations also check the actual unminified bytes.
          if (!hit || !build || old.build !== build) {
            const raw = asset.source.buffer();
            if (raw.includes('assets/js/')) continue;
            sha = hash(raw);
          }
          if (hit && Buffer.isBuffer(hit.code) && (sha === undefined || hit.sha === sha)) {
            compilation.updateAsset(name, new compiler.webpack.sources.RawSource(hit.code), {...info, minimized: true});
            next.set(key, hit);
          } else pending.push({name, key, sha});
        }
        console.log('[render-cache] js=' + next.size + ' misses=' + pending.length +
          ' lookup_ms=' + Math.round(performance.now() - start));
      });
      compilation.hooks.processAssets.tap({name: 'RenderCacheWrite', stage: stage + 1}, () => {
        if (!pending.length && old?.build === build) return;
        for (const {name, key, sha} of pending) {
          const asset = compilation.getAsset(name);
          if (asset?.info.minimized && !asset.info.related?.license && !asset.info.related?.sourceMap) {
            next.set(key, {sha, code: asset.source.buffer()});
          }
        }
        save(file, salt, {build, entries: next});
      });
    });
  }};
}

function installWorker({dir, salt, slots, buffer}) {
  const styles = require('./reading_styles.cjs');
  const minifiers = require('@docusaurus/bundler/lib/minifyHtml.js');
  const utils = require('@docusaurus/core/lib/ssg/ssgUtils.js');
  const original = minifiers.getHtmlMinifier;
  const write = utils.writeStaticFile;
  if (typeof original !== 'function' || typeof write !== 'function') return;
  minifiers.getHtmlMinifier = async args => {
    const minifier = await original(args);
    return {async minify(html) {
      // The canonical URL only bounds disk usage. Never use it as a cache key.
      const canonical = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/)?.[1];
      if (!canonical) return minifier.minify(html);
      const file = path.join(dir, 'html-' + hash(canonical));
      const key = salt + args.type + hash(html);
      const code = read(file, key);
      if (typeof code === 'string') return {code, warnings: []};
      const result = await minifier.minify(html);
      if (!result.warnings.length) save(file, key, result.code);
      return result;
    }};
  };

  const shared = Buffer.from(buffer);
  let css, render, formula, prefix;
  utils.writeStaticFile = async args => {
    const {pathname: route, content, params: {outDir}} = args;
    if (!slots.has(route)) return write(args);
    if (!prefix) {
      const sheet = content.match(styles.mainSheet)?.[1];
      if (!sheet) return write(args);
      css = fs.readFileSync(path.join(outDir, sheet));
      formula = fs.readdirSync(path.join(outDir, 'assets/css')).find(f => /^formulas\.[a-f0-9]{8}\.css$/.test(f));
      prefix = salt + hash(css) + ':' + formula + ':';
    }
    const digest = hash(content);
    const key = prefix + route + ':' + digest;
    const file = path.join(dir, 'page-' + hash(route));
    const cached = read(file, key);
    const hit = typeof cached?.critical === 'string' && Buffer.isBuffer(cached.br);
    let critical = '';
    const html = styles.stylePage(content, route, input => {
      if (hit) return cached.critical;
      render ??= styles.compileStyles(css.toString());
      critical = render(input);
      return critical;
    }, formula);
    const br = hit ? cached.br : await styles.compressPage(html);
    await write({...args, content: html});
    await fs.promises.writeFile(path.join(outDir, route, 'index.html.br'), br);
    if (!hit) save(file, key, {critical, br});
    const offset = slots.get(route);
    shared.write(digest, offset + 1, 32, 'hex');
    shared[offset] = hit ? 1 : 2;
  };
}

const channel = 'feei-render-cache';
let cache;
function install() {
  if (!isMainThread) {
    const ctx = getEnvironmentData(channel);
    if (ctx) installWorker(ctx);
    return;
  }
  if (require('@docusaurus/core/package.json').version !== '3.10.2') return;
  const dir = path.join(path.dirname(process.env.FEEI_SSG_STATE), 'render-v1');
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
  cache = {dir, salt: version()};
  const api = require('@docusaurus/bundler/lib/compiler.js');
  const compile = api.compile;
  api.compile = args => {
    for (const config of args.configs) {
      if (config.name !== 'client' || config.devtool || !config.experiments?.cache?.version) continue;
      config.plugins.push(clientPlugin({dir, revision, salt: cache.salt + config.experiments.cache.version}));
    }
    return compile(args);
  };
}

function start(routes) {
  if (!cache) return;
  const selected = routes.filter(r => /^\/[a-zA-Z0-9_./-]*$/.test(r) && r.endsWith('/') && !r.includes('..'));
  const slots = new Map(selected.map((route, i) => [route, i * 33]));
  const buffer = new SharedArrayBuffer(selected.length * 33);
  setEnvironmentData(channel, {...cache, slots, buffer});
  const data = Buffer.from(buffer);
  return {
    digest(route) {
      const offset = slots.get(route);
      if (offset !== undefined && data[offset]) return data.toString('hex', offset + 1, offset + 33);
    },
    finish() {
      setEnvironmentData(channel, undefined);
      const done = new Set(selected.filter(r => data[slots.get(r)]));
      const hits = selected.filter(r => data[slots.get(r)] === 1).length;
      console.log('[render-cache] pages=' + hits + ' processed=' + done.size);
      return done;
    },
  };
}

module.exports = {install, start, read, save, hash, clientPlugin, installWorker};
