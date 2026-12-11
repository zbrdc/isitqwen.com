import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The server is run the way it is run in production, as its own process, so the
// test exercises the real startup path.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENTRY = path.join(ROOT, 'src', 'serve.mjs');

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

let child;
let base;
let stderr = '';

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [ENTRY], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' }, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', (chunk) => (stderr += chunk));
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`${base}/api/ping`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`the server did not start: ${stderr}`);
});

after(() => child?.kill());

test('a static file says which version it is', async () => {
  const res = await fetch(`${base}/robots.txt`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('etag'), /^"[0-9a-f]+-[0-9a-f]+"$/);
  assert.ok(Date.parse(res.headers.get('last-modified')) > 0);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(res.headers.get('vary'), 'Accept-Encoding');
});

test('a file the client already holds is answered 304, with no body', async () => {
  const first = await fetch(`${base}/robots.txt`);
  const etag = first.headers.get('etag');
  const lastModified = first.headers.get('last-modified');
  const get = (headers, method = 'GET') => fetch(`${base}/robots.txt`, { method, headers });

  const byTag = await get({ 'If-None-Match': etag });
  assert.equal(byTag.status, 304);
  assert.equal(await byTag.text(), '');
  assert.equal(byTag.headers.get('etag'), etag);
  assert.equal(byTag.headers.get('cache-control'), 'public, max-age=300');

  assert.equal((await get({ 'If-None-Match': `W/${etag}` })).status, 304);
  assert.equal((await get({ 'If-None-Match': '"other", ' + etag })).status, 304);
  assert.equal((await get({ 'If-None-Match': '*' })).status, 304);
  assert.equal((await get({ 'If-Modified-Since': lastModified })).status, 304);
  assert.equal((await get({ 'If-None-Match': etag }, 'HEAD')).status, 304);
});

test('a validator the client got wrong gets the whole file', async () => {
  const get = (headers) => fetch(`${base}/robots.txt`, { headers });
  const staleTag = await get({ 'If-None-Match': '"0-0"' });
  assert.equal(staleTag.status, 200);
  assert.ok((await staleTag.text()).length > 0);
  assert.equal((await get({ 'If-Modified-Since': 'Wed, 01 Jan 2020 00:00:00 GMT' })).status, 200);
  // A tag the client does not hold decides, even when the date says it is current.
  assert.equal((await get({ 'If-None-Match': '"0-0"', 'If-Modified-Since': new Date().toUTCString() })).status, 200);
});

test('the generated data is revalidated, and its compressed copy has its own tag', async (t) => {
  const file = '/data/stats.json';
  const plain = await fetch(base + file, { headers: { 'accept-encoding': 'identity' } });
  if (plain.status === 404) return t.skip('site/data has not been built in this checkout');
  assert.equal(plain.status, 200);
  assert.equal(plain.headers.get('cache-control'), 'no-cache');
  const etag = plain.headers.get('etag');
  assert.equal((await fetch(base + file, { headers: { 'accept-encoding': 'identity', 'If-None-Match': etag } })).status, 304);

  const gzipped = await fetch(base + file, { headers: { 'accept-encoding': 'gzip' } });
  if (gzipped.headers.get('content-encoding') !== 'gzip') return; // only files over 1 KB are compressed
  const gzipTag = gzipped.headers.get('etag');
  assert.notEqual(gzipTag, etag);
  assert.match(gzipTag, /-gzip"$/);
  assert.equal((await fetch(base + file, { headers: { 'accept-encoding': 'gzip', 'If-None-Match': gzipTag } })).status, 304);
  // The tag for the plain copy must not vouch for the compressed one.
  assert.equal((await fetch(base + file, { headers: { 'accept-encoding': 'gzip', 'If-None-Match': etag } })).status, 200);
});

test('a missing file is still a 404', async () => {
  assert.equal((await fetch(`${base}/no-such-file.txt`)).status, 404);
  assert.equal((await fetch(`${base}/no-such-file.txt`, { headers: { 'If-None-Match': '*' } })).status, 404);
});
