const {Worker, parentPort, workerData} = require('node:worker_threads');

async function runGroups(routes, task) {
  const groups = Array.from({length: Math.min(5, routes.length)}, () => []);
  routes.forEach((route, i) => groups[i % groups.length].push(route));
  // Wait for all writers before allowing a full render to replace failed output.
  const results = await Promise.allSettled(groups.map(group => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, {workerData: task(group)});
    let result;
    worker.once('message', value => { result = value; });
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code || result === undefined) reject(new Error('Page worker exited without a result: ' + code));
      else resolve(result);
    });
  })));
  const failure = results.find(item => item.status === 'rejected');
  if (failure) throw failure.reason;
  return results.map(item => item.value);
}

if (require.main === module && parentPort) {
  if (workerData.previous) {
    parentPort.postMessage(Object.keys(require('./incremental_ssg.cjs').restore(workerData)));
  } else {
    const {outDir, routes} = workerData;
    require('./reading_styles.cjs').optimizeGroup(outDir, routes).then(() => parentPort.postMessage(true));
  }
}

module.exports = {runGroups};
