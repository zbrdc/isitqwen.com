#!/usr/bin/env node
// The site: static files from site/, plus the pages rendered on demand (a page
// per model, the archive, the base-model hubs, the badge).
//   PORT=4173 node src/serve.mjs
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRelease, getBases, getIndex, getStats, listReleases, relatedReleases } from './archive.mjs';
import { archivePage, badgeSvg, baseHubPage, basePage, modelPage, notFoundPage } from './render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const PAGE_CACHE = 'public, max-age=600';
const CANONICAL_HOST = process.env.CANONICAL_HOST || 'isitqwen.com';
const PER_PAGE = 50;

const hasPage = (release) => Boolean(release.tier) && release.tier !== 'name';

function send(res, status, type, body, { cache = 'no-cache', location } = {}) {
  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': buffer.length,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // Only reachable over HTTPS: the web server redirects plain HTTP first.
    'Strict-Transport-Security': 'max-age=31536000',
    ...(location ? { Location: location } : {}),
  });
  res.end(res.req.method === 'HEAD' ? undefined : buffer);
}

const html = (res, status, body, options) => send(res, status, 'text/html; charset=utf-8', body, options);
const redirect = (res, location) => send(res, 301, 'text/plain; charset=utf-8', `Moved to ${location}\n`, { location });
const notFound = (res, options) => html(res, 404, notFoundPage(options));

async function modelRoute(res, id) {
  if (!/^[^/]+\/[^/]+$/.test(id)) {
    return notFound(res, { title: 'No such model', message: 'A model page lives at /model/<organisation>/<name>.' });
  }
  const release = await findRelease(id);
  if (!release) {
    return notFound(res, {
      title: 'Not in the archive',
      message: `${id} has not been classified yet. The checker can look at it now.`,
      checkId: id,
    });
  }
  if (!hasPage(release)) {
    return notFound(res, {
      title: 'No page for this model',
      message: `${id} is in the archive, but only its name or a tag mentions Qwen. That is not enough evidence for a page of its own.`,
      checkId: id,
    });
  }
  html(res, 200, modelPage(release, await relatedReleases(release)), { cache: PAGE_CACHE });
}

async function archiveRoute(res, params) {
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const query = {
    q: (params.get('q') || '').trim().slice(0, 100),
    base: params.get('base') || '',
    org: params.get('org') || '',
    tier: params.get('tier') || '',
    task: params.get('task') || '',
  };
  const result = await listReleases({ page, perPage: PER_PAGE, ...query });
  const stats = await getStats();
  html(res, 200, archivePage({ result, page, perPage: PER_PAGE, params: query, trackingSince: stats?.trackingSince }));
}

async function baseHubRoute(res) {
  const [bases, index, latest] = await Promise.all([getBases(), getIndex(), listReleases({ perPage: 30 })]);
  let total = 0;
  for (const date of index.dates) total += index.counts[date] ?? 0;
  html(res, 200, baseHubPage({ bases, latest: latest.releases, total }), { cache: PAGE_CACHE });
}

async function baseRoute(res, slug) {
  const base = (await getBases()).find((b) => b.slug === slug);
  if (!base) {
    return notFound(res, { title: 'No such base model', message: 'There is no page for that base model.' });
  }
  const result = await listReleases({ perPage: 200, base: base.id, maxDays: 60 });
  html(res, 200, basePage({ base, result }), { cache: PAGE_CACHE });
}

async function badgeRoute(res, id) {
  const release = await findRelease(id);
  if (!release || !hasPage(release)) {
    return notFound(res, { title: 'No badge for this model', message: `${id} has no page, so it has no badge.`, checkId: id });
  }
  send(res, 200, 'image/svg+xml; charset=utf-8', badgeSvg(), { cache: 'public, max-age=3600' });
}

async function staticFile(res, pathname) {
  let relative = pathname;
  const last = relative.slice(relative.lastIndexOf('/') + 1);
  if (!last.includes('.')) {
    // An address without an extension is a page: /about -> /about/ -> /about/index.html.
    if (!relative.endsWith('/')) {
      try {
        await fs.access(path.join(ROOT, relative, 'index.html'));
        return redirect(res, `${relative}/${new URL(res.req.url, 'http://localhost').search}`);
      } catch {
        return notFound(res, { title: 'Page not found', message: 'There is nothing at this address.' });
      }
    }
    relative += 'index.html';
  }
  const file = path.join(ROOT, relative);
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, 'text/plain; charset=utf-8', 'Forbidden\n');
  try {
    const body = await fs.readFile(file);
    const cache = relative.startsWith('/data/') ? 'no-cache' : 'public, max-age=300';
    send(res, 200, TYPES[path.extname(file)] || 'application/octet-stream', body, { cache });
  } catch (err) {
    if (err.code !== 'ENOENT' && err.code !== 'EISDIR') console.error(err);
    notFound(res, { title: 'Page not found', message: 'There is nothing at this address.' });
  }
}

async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed\n');

  // One address per page: the www alias redirects to the canonical host.
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  if (host === `www.${CANONICAL_HOST}`) {
    const target = req.url.startsWith('/') ? req.url : '/';
    return redirect(res, `https://${CANONICAL_HOST}${target}`);
  }

  const url = new URL(req.url, 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, 'text/plain; charset=utf-8', 'Bad request\n');
  }

  if (pathname === '/api/ping') return send(res, 200, 'text/plain; charset=utf-8', 'isitqwen ok\n');

  if (pathname.startsWith('/model/')) {
    const rest = pathname.slice('/model/'.length);
    const id = rest.replace(/\/+$/, '');
    if (id !== rest) return redirect(res, `/model/${id}`);
    return modelRoute(res, id);
  }
  if (pathname === '/models') return redirect(res, `/models/${url.search}`);
  if (pathname === '/models/') return archiveRoute(res, url.searchParams);

  if (pathname === '/base-model/qwen') return redirect(res, '/base-model/qwen/');
  if (pathname === '/base-model/qwen/') return baseHubRoute(res);
  if (pathname.startsWith('/base-model/qwen/')) {
    const rest = pathname.slice('/base-model/qwen/'.length);
    if (!rest.endsWith('/')) return redirect(res, `/base-model/qwen/${rest}/`);
    const slug = rest.slice(0, -1);
    if (!/^[a-z0-9-]+$/.test(slug)) return notFound(res, { title: 'No such base model', message: 'There is no page for that base model.' });
    return baseRoute(res, slug);
  }

  if (pathname.startsWith('/badge/') && pathname.endsWith('.svg')) return badgeRoute(res, pathname.slice('/badge/'.length, -'.svg'.length));

  return staticFile(res, pathname);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) send(res, 500, 'text/plain; charset=utf-8', 'Internal error\n');
    else res.end();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`isitqwen.com is at http://${HOST}:${PORT}/`);
});
