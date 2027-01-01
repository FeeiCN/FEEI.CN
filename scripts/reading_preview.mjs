import {access} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import compression from 'compression';
import sirv from 'sirv';

export async function preview(url) {
  if (url) return {url: new URL(url), close() {}};
  await access('build/security-design/index.html');
  const assets = sirv('build', {etag: true});
  const compress = compression();
  const server = createServer((req, res) => compress(req, res, () => assets(req, res)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: new URL('http://127.0.0.1:' + server.address().port + '/security-design/'),
    close: () => server.close(),
  };
}
