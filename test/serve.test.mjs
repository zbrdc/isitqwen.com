import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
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
let accessLog;

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  accessLog = path.join(os.tmpdir(), `isitqwen-access-${process.pid}.log`);
  await fs.rm(accessLog, { force: true });
  child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ACCESS_LOG: accessLog },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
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

test('the home page is server-rendered, with the newest releases in its HTML', async (t) => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /<h1>Is it Qwen\?<\/h1>/);
  assert.match(html, /<p class="answer">Yes\.<\/p>/);
  assert.match(html, /id="feed-list"/);
  assert.match(html, /"@type":"WebSite","@id":"https:\/\/isitqwen\.com\/#website"/);
  // Nothing a crawler reads is left for a script to fill in.
  assert.doesNotMatch(html, /Loading the newest release/);
  const data = await fetch(`${base}/data/latest.json`);
  if (data.status !== 200) return t.skip('site/data has not been built in this checkout');
  const latest = await data.json();
  if (latest.releases.length > 0) {
    const id = latest.releases[0].id;
    assert.ok(html.includes(`/model/${id.split('/').map(encodeURIComponent).join('/')}`), `the page names ${id}`);
  }
});

test('the prose pages answer, and the method page carries its questions', async () => {
  for (const path of ['/about/', '/methodology/', '/releases/']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type'), /text\/html/);
  }
  const method = await (await fetch(`${base}/methodology/`)).text();
  assert.match(method, /<h1>How to tell if a model is Qwen<\/h1>/);
  assert.match(method, /"@type":"FAQPage"/);
  assert.match(method, /Questions people ask/);
  // One address per page: the bare paths redirect to the trailing-slash ones.
  for (const path of ['/about', '/methodology', '/releases']) {
    const res = await fetch(base + path, { redirect: 'manual' });
    assert.equal(res.status, 301, path);
    assert.equal(res.headers.get('location'), `${path}/`);
  }
});

test('a day page lists that day, and a day outside the archive is a 404', async (t) => {
  const indexRes = await fetch(`${base}/data/index.json`);
  if (indexRes.status !== 200) return t.skip('site/data has not been built in this checkout');
  const index = await indexRes.json();
  if (!index.dates?.length) return t.skip('the archive has no days in this checkout');
  const res = await fetch(`${base}/releases/${index.dates[0]}/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<h1>Qwen releases on /);
  assert.match(html, /<link rel="canonical" href="https:\/\/isitqwen\.com\/releases\//);
  assert.match(html, /"@type":"CollectionPage"/);
  assert.match(html, /href="\/releases\/">Every day<\/a>/);
  assert.equal((await fetch(`${base}/releases/1999-01-01/`)).status, 404);
});

test('the JSON behind the pages is not offered to the index', async (t) => {
  const res = await fetch(`${base}/data/stats.json`);
  if (res.status !== 200) return t.skip('site/data has not been built in this checkout');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
});

test('the files an AI assistant reads are served as text and JSON', async (t) => {
  const llms = await fetch(`${base}/llms.txt`);
  if (llms.status === 404) return t.skip('the build has not been run in this checkout');
  assert.equal(llms.status, 200);
  assert.match(llms.headers.get('content-type'), /text\/plain/);
  const text = await llms.text();
  assert.match(text, /^# Is It Qwen\?\n/);
  assert.match(text, /https:\/\/isitqwen\.com\/llms-full\.txt/);

  const full = await fetch(`${base}/llms-full.txt`);
  assert.equal(full.status, 200);
  assert.match(await full.text(), /## The latest Qwen releases/);

  const feed = await fetch(`${base}/feed.json`);
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get('content-type'), /application\/json/);
  const parsed = await feed.json();
  assert.equal(parsed.version, 'https://jsonfeed.org/version/1.1');
  assert.ok(parsed.items.length > 0);
});

test('a model page advertises a social card of its own', async (t) => {
  const indexRes = await fetch(`${base}/data/index.json`);
  if (indexRes.status !== 200) return t.skip('site/data has not been built in this checkout');
  const index = await indexRes.json();
  const id = Object.keys(index.ids ?? {})[0];
  if (!id) return t.skip('the archive is empty in this checkout');

  const page = await (await fetch(`${base}/model/${id}`)).text();
  const encoded = id.split('/').map(encodeURIComponent).join('/');
  assert.ok(page.includes(`<meta property="og:image" content="https://isitqwen.com/og/${encoded}.png">`), 'the page names its own card');

  const res = await fetch(`${base}/og/${id}.png`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const png = Buffer.from(await res.arrayBuffer());
  assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});

test('a base model has a feed of its own, and the site-wide feed is still a file', async (t) => {
  const indexRes = await fetch(`${base}/data/index.json`);
  if (indexRes.status !== 200) return t.skip('site/data has not been built in this checkout');
  const index = await indexRes.json();
  const bases = await (await fetch(`${base}/data/bases.json`)).json();
  const baseId = bases?.bases?.[0]?.id;
  if (!baseId) return t.skip('no base models in this checkout');

  const res = await fetch(`${base}/feed.xml?base=${encodeURIComponent(baseId)}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/rss\+xml/);
  const xml = await res.text();
  assert.match(xml, /<rss version="2\.0">/);
  assert.ok(xml.includes(`<title>${baseId} fine-tunes | Is It Qwen?</title>`), 'the feed names its base');
  // What it lists comes from the archive.
  const ids = [...xml.matchAll(/<guid isPermaLink="false">([^<]+)<\/guid>/g)].map((m) => m[1]);
  assert.ok(ids.length > 0, 'the base has releases');
  for (const id of ids) {
    assert.ok(index.ids[id], `${id} is in the archive`);
  }

  const plain = await fetch(`${base}/feed.xml`);
  assert.equal(plain.status, 200);
  assert.match(await plain.text(), /<title>Is It Qwen\?<\/title>/);

  const bad = await fetch(`${base}/feed.xml?base=nonsense`);
  assert.equal(bad.status, 404);
});

test('a publisher has a feed of its own', async (t) => {
  const indexRes = await fetch(`${base}/data/index.json`);
  if (indexRes.status !== 200) return t.skip('site/data has not been built in this checkout');
  const index = await indexRes.json();
  const id = Object.keys(index.ids ?? {})[0];
  if (!id) return t.skip('the archive is empty in this checkout');
  const org = id.split('/')[0];

  const res = await fetch(`${base}/feed.xml?org=${encodeURIComponent(org)}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/rss\+xml/);
  const xml = await res.text();
  assert.ok(xml.includes(`<title>${org} on Is It Qwen?</title>`), 'the feed names its publisher');
  for (const guid of [...xml.matchAll(/<guid isPermaLink="false">([^<]+)<\/guid>/g)].map((m) => m[1])) {
    assert.ok(guid.startsWith(`${org}/`), `${guid} is published by ${org}`);
  }

  assert.equal((await fetch(`${base}/feed.xml?org=one/two`)).status, 404);
});

test('a search that names a base model points at its fine-tunes', async (t) => {
  const basesRes = await fetch(`${base}/data/bases.json`);
  if (basesRes.status !== 200) return t.skip('site/data has not been built in this checkout');
  const top = (await basesRes.json())?.bases?.[0];
  if (!top) return t.skip('no base models in this checkout');

  const html = await (await fetch(`${base}/models/?q=${encodeURIComponent(top.id.split('/')[1])}`)).text();
  assert.match(html, /fine-tunes of/);
  assert.ok(html.includes(`/base-model/qwen/${top.slug}/`), 'it links the hub page for that base');
});

test('an address shaped like a credential is refused, and never echoed', async () => {
  // Built, not written out: a literal token in this file would itself be a leak.
  const id = `mista77lee/hf_${'b'.repeat(30)}`;
  const page = await fetch(`${base}/model/${id}`);
  assert.equal(page.status, 404);
  assert.doesNotMatch(await page.text(), /hf_/);

  const card = await fetch(`${base}/og/${id}.png`);
  assert.equal(card.status, 404);
});

test('the official releases page answers, and its bare address redirects', async () => {
  const res = await fetch(`${base}/qwen/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<h1>Official Qwen releases<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/isitqwen\.com\/qwen\/"/);

  const redirect = await fetch(`${base}/qwen`, { redirect: 'manual' });
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), '/qwen/');
});

test('the server keeps an access log, without the noise', async () => {
  await fetch(`${base}/qwen/`, { headers: { 'user-agent': 'IsItQwenTest/1.0' } });
  await fetch(`${base}/api/ping`, { headers: { 'user-agent': 'IsItQwenTest/ping' } });
  // The log is buffered for a second, so a request does not wait on the disk.
  await new Promise((resolve) => setTimeout(resolve, 1600));
  const log = await fs.readFile(accessLog, 'utf8');
  assert.match(log, /\tGET\t\/qwen\/\t200\t\d+\tIsItQwenTest\/1\.0/);
  assert.doesNotMatch(log, /IsItQwenTest\/ping/);
});
