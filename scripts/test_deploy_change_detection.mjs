import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import test from 'node:test';
import {pruneBuildCache} from './prune_build_cache.mjs';
import {deploymentScope} from './deployment_scope.mjs';

test('data and workflow changes do not rebuild pages', () => {
  assert.deepEqual(deploymentScope(['static/data/health/day.json', '.github/workflows/macnimi-data-sync.yml', 'scripts/sync_health_data.mjs']), {pages: false, search: false, data: true});
  assert.deepEqual(deploymentScope([]), {pages: false, search: false, data: false});
});

test('index generation changes rebuild only search; client loaders rebuild pages', () => {
  for (const file of ['scripts/build_search_index.mjs', 'scripts/search_index_storage.mjs', 'config/search-zh-dict.txt']) {
    assert.deepEqual(deploymentScope([file]), {pages: false, search: true, data: false});
  }
  for (const file of ['docs/测试.md', 'src/theme/TOC/index.tsx', 'static/data-backup/day.json', 'scripts/search_worker_loader.cjs', 'scripts/incremental_ssg.cjs', 'scripts/build_independent.txt', 'scripts/page_workers.cjs', 'scripts/render_cache.cjs', 'scripts/reading_styles.cjs', 'scripts/split_build.sh', 'scripts/split_compiler.cjs', 'scripts/markdown_dependencies_loader.cjs', 'plugins/fastSearchPlugin.ts', 'package-lock.json']) {
    assert.equal(deploymentScope([file]).pages, true, file);
  }
});

test('missing deployed baseline conservatively rebuilds', () => {
  const result = spawnSync(process.execPath, ['scripts/deployment_scope.mjs', 'missing-ref', 'HEAD'], {encoding: 'utf8'});
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).pages, true);
});

test('Actions checks avoid building or transferring pages; server owns the strict build', () => {
  const require = createRequire(import.meta.url);
  const yaml = require('js-yaml');
  const check = yaml.load(fs.readFileSync(new URL('../.github/workflows/check.yml', import.meta.url), 'utf8'));
  const deploy = yaml.load(fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8'));
  const checks = check.jobs.check.steps.map((step) => step.run || '').join('\n');
  assert.doesNotMatch(checks, /npm run build|docusaurus build|site_artifact/);
  assert.match(checks, /check_docs_quality_gate.mjs --changed/);
  assert.match(checks, /npm run typecheck/);
  assert.equal(deploy.on.workflow_run, undefined);
  assert.ok(deploy.on.workflow_call.inputs.checked_sha.required);
  assert.equal(check.jobs.publish.needs, 'check');
  assert.equal(check.jobs.publish.uses, './.github/workflows/deploy.yml');
  assert.match(check.jobs.publish.if, /event_name != 'pull_request'/);
  assert.equal(check.jobs.check.secrets, undefined);
  assert.equal(deploy.on.push, undefined);
  const publishing = deploy.jobs.deploy.steps.map((step) => step.run || '').join('\n');
  assert.doesNotMatch(publishing, /scp |download-artifact|site_artifact/);
  assert.match(publishing, /env CI_STRICT=true .*DOCUSAURUS_PERF_LOGGER=true/);
  assert.ok(publishing.indexOf('run_build') < publishing.indexOf('group_start "Publish release"'));
  assert.match(publishing, /mv -Tf "\$next_current_link" "\$current_link"/);
});

test('page deployments never rebuild search; nightly workflow targets the locked published release', () => {
  const require = createRequire(import.meta.url);
  const yaml = require('js-yaml');
  const workflow = fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  assert.match(workflow, /node scripts\/deployment_scope.mjs/);
  const deploy = yaml.load(workflow).jobs.deploy.steps.map((step) => step.run || '').join('\n');
  assert.doesNotMatch(deploy, /build_search_index\.mjs|nohup|index_ready|search_changed/);
  const nightly = yaml.load(fs.readFileSync(new URL('../.github/workflows/search-index.yml', import.meta.url), 'utf8'));
  assert.deepEqual(nightly.on.schedule, [{cron: '0 19 * * *'}]);
  assert.equal(nightly.on.push, undefined);
  assert.equal(nightly.on.workflow_run, undefined);
  const run = nightly.jobs.index.steps.find((step) => step.name === 'Rebuild search index for the published release').run;
  assert.ok(run.indexOf('flock --wait 600 9') >= 0);
  assert.ok(run.indexOf('flock --wait 600 9') < run.indexOf('readlink -f'));
  assert.match(run, /readlink -f "\$SITE_ROOT\/current"/);
  assert.match(run, /timeout .* node scripts\/build_search_index\.mjs "\$release_dir"/);
  assert.doesNotMatch(run, /git pull|npm ci|npm run build|nohup/);
});

test('new page releases inherit the last nightly index and its status without regeneration', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const inheritance = workflow.match(/          if \[ -n "\$previous_release" \] && \[ -s "\$previous_release\/search-index.json" \]; then[\s\S]*?\n          fi/)[0];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-nightly-search-'));
  try {
    const previous = path.join(root, 'previous');
    const staging = path.join(root, 'staging');
    fs.mkdirSync(path.join(previous, 'search-index-assets'), {recursive: true});
    fs.mkdirSync(staging);
    const files = ['search-index.json', 'search-index-manifest.json', 'search-index-status.json', 'search-index-assets/shard.json.gz'];
    for (const file of files) fs.writeFileSync(path.join(previous, file), `last-night:${file}`);
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', 'previous_release="$1"; staging_dir="$2";\n' + inheritance,
      'inheritance-test', previous, staging], {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    for (const file of files) {
      const old = path.join(previous, file);
      const current = path.join(staging, file);
      assert.equal(fs.statSync(current).ino, fs.statSync(old).ino);
      fs.writeFileSync(current + '.tmp', 'refreshed');
      fs.renameSync(current + '.tmp', current);
      assert.equal(fs.readFileSync(old, 'utf8'), `last-night:${file}`);
      assert.equal(fs.readFileSync(current, 'utf8'), 'refreshed');
    }
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('manual recovery clears only Rspack cache under the deployment lock and forces a build', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  assert.match(workflow, /reset_rspack_cache:\n\s+description: .+\n\s+type: boolean\n\s+default: false/);
  assert.match(workflow, /RESET_RSPACK_CACHE='\$\{\{ inputs.reset_rspack_cache \|\| false \}\}'/);
  const cleanup = workflow.match(/build_cache="\$site_root\/build-cache"\n\s+if \[ "\$RESET_RSPACK_CACHE" = true \]; then[\s\S]*?\n\s+fi/)[0];
  assert.ok(workflow.indexOf('flock --wait 1200 9') < workflow.indexOf(cleanup));
  const skip = workflow.match(/if \[ "\$pages_changed" = false \].*?; then/)[0];
  for (const reset of ['false', 'true']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-cache-recovery-'));
    try {
      for (const file of ['build-cache/rspack/pack', 'build-cache/mdx/compiled', 'data/record.json', 'releases/current/index.html']) {
        fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
        fs.writeFileSync(path.join(root, file), 'keep');
      }
      const result = spawnSync('bash', ['-euo', 'pipefail', '-c',
        'site_root="$1"; RESET_RSPACK_CACHE="$2"; pages_changed=false; previous_release=existing;\n'
        + cleanup + '\n' + skip + '\n echo skip; else echo build; fi', 'recovery-test', root, reset], {encoding: 'utf8'});
      assert.equal(result.status, 0, result.stderr);
      assert.equal(fs.existsSync(path.join(root, 'build-cache/rspack/pack')), reset === 'false');
      for (const file of ['build-cache/mdx/compiled', 'data/record.json', 'releases/current/index.html']) {
        assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), 'keep');
      }
      assert.equal(result.stdout.trim().split('\n').at(-1), reset === 'true' ? 'build' : 'skip');
    } finally {
      fs.rmSync(root, {recursive: true, force: true});
    }
  }
});

test('cache pressure evicts only stale Rspack generations and retains the latest pair', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-cache-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const dirs = ['mdx', 'rspack/unrecognized', ...[1, 2, 3, 4].map(n => 'rspack/' + String(n).repeat(16))];
  for (const [i, dir] of dirs.entries()) {
    const file = path.join(root, dir, 'storage_meta');
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, 'cache');
    const age = new Date(Date.now() - (20 - i) * 86400000);
    fs.utimesSync(file, age, age);
  }
  pruneBuildCache(root);
  assert.ok(fs.existsSync(path.join(root, dirs[2])));
  pruneBuildCache(root, 0);
  for (const [i, dir] of dirs.entries()) assert.equal(fs.existsSync(path.join(root, dir)), i !== 2 && i !== 3);
  fs.mkdirSync(path.join(root, dirs[2]));
  pruneBuildCache(root, 0);
  assert.ok(fs.existsSync(path.join(root, dirs[2])));
});

test('data is staged outside static and restored after interrupted deployments', t => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const setup = workflow.match(/hidden_data_dir="[^"]+"/)[0];
  const restore = workflow.match(/restore_data_source\(\) \{[\s\S]*?\n          \}/)[0];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-data-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  fs.mkdirSync(path.join(root, 'static/data'), {recursive: true});
  fs.writeFileSync(path.join(root, 'static/data/check'), 'saved');
  const result = spawnSync('bash', ['-euo', 'pipefail', '-c', `
    repo_dir="$PWD"
    ${setup}
    ${restore}
    mv static/data "$hidden_data_dir"
    test -z "$(ls -A static)"
    restore_data_source
    mv static/data static/.data.deploy-hidden
    restore_data_source
  `], {cwd: root, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(root, 'static/data/check'), 'utf8'), 'saved');
});

test('parallelism respects CPU count and the available memory before the build', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const configure = workflow.match(/          split_build=true[\s\S]*?export DOCUSAURUS_SSG_WORKER_THREAD_COUNT=.*\n/)[0];
  for (const [cpus, memory, expected] of [
    [8, 12582912, '8 8 true true'], [16, 16000000, '8 8 true true'],
    [8, 12582911, '6 4 true false'], [6, 16000000, '6 4 true false'],
    [8, 6500000, '6 4 true false'], [8, 5800000, '4 2 true false'],
    [8, 5000000, '4 2 false false'], [1, 9000000, '1 1 true false'],
  ]) {
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', `
      unset DOCUSAURUS_NO_PERSISTENT_CACHE
      cpus=${cpus}
      available_kib=${memory}
      ${configure}
      echo "$RAYON_NUM_THREADS $DOCUSAURUS_SSG_WORKER_THREAD_COUNT $split_build $FEEI_PARALLEL_BUILD"
    `], {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  }
});

test('split build selects exactly one persistent compiler and rejects unexpected configs', () => {
  const {selectCompiler} = createRequire(import.meta.url)('./split_compiler.cjs');
  const configs = ['client', 'server'].map(name => ({name, cache: true, experiments: {cache: {type: 'persistent'}}}));
  for (const config of configs) assert.equal(selectCompiler(configs, config.name), config);
  assert.throws(() => selectCompiler(configs.slice(1), 'server'), /compiler list/);
  configs[0].cache = false;
  assert.throws(() => selectCompiler(configs, 'client'), /persistent/);
});

test('failed split builds retry in a clean staging directory and block publication on double failure', t => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const branch = workflow.match(/          if \[ "\$split_build" = true \] && run_build[\s\S]*?\n          fi\n/)[0];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feei-retry-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  for (const [split, first, second, calls, status] of [
    [true, 0, 1, 'split', 0], [true, 1, 0, 'split fallback', 0],
    [true, 1, 1, 'split fallback', 1], [false, 1, 0, 'fallback', 0],
  ]) {
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', `
      staging_dir="$PWD/test.tmp"
      split_build=${split}
      FEEI_PARALLEL_BUILD=${split}
      build_resource_snapshot() { :; }
      run_build() {
        if [ "$1" = bash ]; then
          echo split >&2
          mkdir -p "$staging_dir"
          return ${first}
        fi
        if [ "$split_build" = true ]; then
          [[ "$FEEI_PARALLEL_BUILD $RAYON_NUM_THREADS $DOCUSAURUS_SSG_WORKER_THREAD_COUNT" == "false 6 4" ]] || exit 11
        fi
        [ ! -e "$staging_dir" ] || exit 12
        [[ "$*" == *DOCUSAURUS_NO_PERSISTENT_CACHE=true*RESET_RSPACK_CACHE=true* ]] || exit 13
        echo fallback >&2
        return ${second}
      }
      ${branch}
    `], {cwd: root, encoding: 'utf8'});
    assert.equal(result.status, status);
    assert.equal(result.stderr.trim().split('\n').join(' '), calls);
  }
});

test('light checks require a known base and exclude renamed code, MDX and mixed pushes', t => {
  const yaml = createRequire(import.meta.url)('js-yaml');
  const check = yaml.load(fs.readFileSync(new URL('../.github/workflows/check.yml', import.meta.url), 'utf8'));
  const steps = check.jobs.check.steps;
  const scope = steps.find(step => step.id === 'scope');
  assert.equal(scope.if, "github.event_name == 'push'");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feei-scope-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const result = spawnSync('bash', ['-eu', '-c', `
    git init -q
    git config user.name Test
    git config user.email test@example.org
    mkdir -p docs/a static/data
    echo x > code.ts
    git add . && git commit -qm base
    BASE=$(git rev-parse HEAD)
    GITHUB_OUTPUT="$PWD/.git/check"
    identify() {
      git add -A && git commit -qm update
      ${scope.run}
      grep -q '^light=true$' "$GITHUB_OUTPUT" && echo light || echo full
      : > "$GITHUB_OUTPUT"
      BASE=$(git rev-parse HEAD)
    }
    echo body > docs/a/正文.md
    identify
    echo '{}' > static/data/a.json
    identify
    mv code.ts docs/moved.md
    identify
    echo component > docs/page.mdx
    identify
    echo mixed > docs/mixed.md
    echo x > code.ts
    identify
  `], {cwd: root, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'light\nlight\nfull\nfull\nfull');
});

test('parallel compilers overlap, isolate metadata and both finish before rendering or fallback', t => {
  const script = path.resolve('scripts/split_build.sh');
  for (const failure of ['none', 'client', 'server']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feei-parallel-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    const stub = (name, body) => fs.writeFileSync(path.join(root, name), '#!/bin/bash\nset -eu\n' + body, {mode: 0o755});
    stub('unshare', '[[ "$1 $2 $3" == "--mount --propagation private" ]]; shift 3; exec "$@"');
    stub('mount', '[[ "$1" == --bind && "$2" == "$FEEI_BUILD_METADATA/generated" && -d "$2" && "$3" == "$PWD/.docusaurus" ]]');
    stub('node', `
      out=$4
      part=\${FEEI_COMPILER:-render}
      if [[ "$part" == render ]]; then
        test -f client.done && test -f server.done && test -s "$out/__server/server.bundle.js" || exit 10
        echo html > "$out/index.html"
        mv "$out/__server" rendered
        exit 0
      fi
      echo "$FEEI_BUILD_METADATA" > "$part.start"
      for i in {1..100}; do
        if [[ -s client.start && -s server.start ]]; then break; fi
        sleep 0.02
      done
      [[ -s client.start && -s server.start ]] || exit 11
      if [[ $part == client ]]; then
        mkdir -p "$out/assets/js"
        echo manifest > .docusaurus/client-manifest.json
      else
        mkdir -p "$out/__server"
        echo bundle > "$out/__server/server.bundle.js"
      fi
      touch "$part.done"
      if [[ $FAIL == "$part" ]]; then exit 12; fi
    `);
    const result = spawnSync('bash', [script, path.join(root, 'out')], {cwd: root, encoding: 'utf8',
      env: {...process.env, PATH: root + ':' + process.env.PATH, FEEI_PARALLEL_BUILD: 'true',
        FEEI_SSG_STATE: 'state', FEEI_SSG_PREVIOUS: '/' + 'a'.repeat(40), FAIL: failure}});
    assert.equal(result.status, failure === 'none' ? 0 : 12, result.stdout + result.stderr);
    assert.equal(fs.existsSync(path.join(root, 'out/index.html')), failure === 'none');
    const metadata = ['client', 'server'].map(part => {
      assert.ok(fs.existsSync(path.join(root, part + '.done')));
      return fs.readFileSync(path.join(root, part + '.start'), 'utf8').trim();
    });
    assert.notEqual(...metadata);
    assert.ok(metadata.every(dir => !fs.existsSync(dir)));
  }
});

test('high-memory builds share one process and propagate failures', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feei-combined-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  for (const part of ['client', 'server']) {
    const cache = path.join(root, 'node_modules/.cache/rspack', part);
    fs.mkdirSync(cache, {recursive: true});
    fs.writeFileSync(path.join(cache, 'storage_meta'), 'cached');
  }
  const git = (...args) => {
    const result = spawnSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', ...args], {cwd: root, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q');
  git('commit', '--allow-empty', '-qm', 'baseline');
  const head = git('rev-parse', 'HEAD');
  fs.mkdirSync(path.join(root, 'scripts'));
  const addScript = name => {
    fs.writeFileSync(path.join(root, 'scripts', name), 'fixture');
    git('add', 'scripts/' + name);
    git('commit', '-qm', name);
  };
  addScript('automation_tasks.py');
  fs.writeFileSync(path.join(root, 'node'), `#!/bin/bash
    set -eu
    [[ "$FEEI_PAGE_WORKERS" == true && "$FEEI_SPLIT_BUILD" == true ]]
    if [[ "\${FEEI_COMPILER:-}" == client ]]; then exit 23; fi
    [[ "$NODE_OPTIONS" == --require=./scripts/incremental_ssg.cjs ]]
    [[ -z \${FEEI_COMPILER:-} && -z \${DOCUSAURUS_SKIP_BUNDLING:-} ]]
    mkdir "$4"
    echo html > "$4/index.html"
    exit "$STATUS"
  `, {mode: 0o755});
  fs.writeFileSync(path.join(root, 'unshare'), '#!/bin/bash\nexit 0\n', {mode: 0o755});
  for (const status of [0, 12, 23]) {
    if (status === 23) addScript('build_compliance_ontology.py');
    const result = spawnSync('bash', [path.resolve('scripts/split_build.sh'), path.join(root, 'out-' + status)],
      {cwd: root, encoding: 'utf8', env: {...process.env, PATH: root + ':' + process.env.PATH,
        FEEI_PARALLEL_BUILD: 'true', FEEI_SSG_PREVIOUS: '/' + head, FEEI_SSG_STATE: path.join(root, 'state'), STATUS: status === 12 ? "12" : "0"}});
    assert.equal(result.status, status, result.stdout + result.stderr);
  }
});
