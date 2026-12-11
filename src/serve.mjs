#!/usr/bin/env node
// The site: static files from site/, plus the pages rendered on demand (a page
// per model, the archive, the base-model hubs, the badge).
//   PORT=4173 node src/serve.mjs
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  canonicalId,
  findRelease,
  getBases,
  getIndex,
  getOtherBases,
  getOtherLedger,
  getMonths,
  getStats,
  listReleases,
  relatedReleases,
  summarizeMonth,
} from './archive.mjs';
import { ISSUES } from './qwendex.mjs';
import {
  archivePage,
  badgeSvg,
  baseHubPage,
  basePage,
  modelPage,
  notFoundPage,
  notQwenPage,
  qwendexIndexPage,
  qwendexIssuePage,
} from './render.mjs';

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
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

// The analytics tag sends its hits to more than one Google address and picks
// between them itself. Every one has to be allowed, or a hit is dropped.
const ANALYTICS =
  'https://*.google-analytics.com https://analytics.google.com https://www.google.com https://stats.g.doubleclick.net https://www.googletagmanager.com';

// No inline scripts: the analytics snippet is served as /js/gtag.js, so this needs no hashes.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.googletagmanager.com",
  // app.js sets style attributes on the bars and meters it draws.
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: ${ANALYTICS}`,
  "font-src 'self'",
  `connect-src 'self' https://huggingface.co ${ANALYTICS}`,
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "form-action 'self'",
].join('; ');

const PAGE_CACHE = 'public, max-age=600';
const CANONICAL_HOST = process.env.CANONICAL_HOST || 'isitqwen.com';
const PER_PAGE = 50;
const OTHER_PER_PAGE = 50;
const COMPRESSIBLE = new Set(['.json']); // the web server compresses the other text types itself
const COMPRESSED_LIMIT = 24;
const compressed = new Map(); // file -> { mtimeMs, body }

function send(res, status, type, body, { cache = 'no-cache', location, headers } = {}) {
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
    'Content-Security-Policy': CSP,
    ...(location ? { Location: location } : {}),
    ...headers,
  });
  res.end(res.req.method === 'HEAD' ? undefined : buffer);
}

/**
 * The validators for one file. The build rewrites a file by renaming a new one
 * over it, so its size and modification time change with every version. A
 * compressed copy is a different representation, so it gets its own tag.
 */
const validators = (stat, suffix = '') => ({
  ETag: `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}${suffix}"`,
  'Last-Modified': new Date(stat.mtimeMs).toUTCString(),
});

/** True when the client already holds this version, so it can be told nothing changed. */
function isFresh(req, etag, lastModified) {
  const noneMatch = req.headers['if-none-match'];
  if (noneMatch !== undefined) {
    // If-None-Match decides on its own when it is sent. Weak comparison: the bytes are the same either way.
    const tags = noneMatch.split(',').map((tag) => tag.trim().replace(/^W\//, ''));
    return tags.includes('*') || tags.includes(etag);
  }
  const since = Date.parse(req.headers['if-modified-since']);
  return Number.isFinite(since) && Date.parse(lastModified) <= since;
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
    // Hugging Face ids are case-sensitive; a mistyped capitalisation still leads to the page.
    const canonical = await canonicalId(id);
    if (canonical) return redirect(res, `/model/${canonical}`);
    return notFound(res, {
      title: 'Not in the archive',
      message: `${id} has not been classified yet. The checker can look at it now.`,
      checkId: id,
    });
  }
  html(res, 200, modelPage(release, await relatedReleases(release)), { cache: PAGE_CACHE });
}

async function archiveRoute(res, params) {
  // The second view of the list: what the rest of Hugging Face is built on.
  if (params.get('view') === 'rest') {
    return html(res, 200, archivePage({ view: 'rest', rest: await getOtherBases() }), { cache: PAGE_CACHE });
  }
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const query = {
    q: (params.get('q') || '').trim().slice(0, 100),
    base: params.get('base') || '',
    org: params.get('org') || '',
    tier: params.get('tier') || '',
    task: params.get('task') || '',
  };
  const result = await listReleases({ page, perPage: PER_PAGE, ...query });
  // An address past the end of the list is not an empty page; it is no page.
  const pages = Math.max(1, Math.ceil(result.total / PER_PAGE));
  if (page > pages) {
    const searched = Boolean(query.q || query.base || query.org || query.tier || query.task);
    return notFound(res, {
      title: 'No such page of the archive',
      message: `${searched ? 'That search has' : 'The archive has'} ${pages} ${pages === 1 ? 'page' : 'pages'} of releases. Page ${page} does not exist.`,
    });
  }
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
  if (!release) {
    return notFound(res, { title: 'No badge for this model', message: `${id} has not been classified yet, so it has no badge.`, checkId: id });
  }
  if (release.tier === 'name') {
    return notFound(res, { title: 'No badge for this model', message: `${id} is a name-only match, so it has no badge.`, checkId: id });
  }
  send(res, 200, 'image/svg+xml; charset=utf-8', badgeSvg(), { cache: 'public, max-age=3600' });
}

async function notQwenRoute(res, params) {
  const requested = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const q = (params.get('q') || '').trim().slice(0, 100);
  const [stats, ledger, all] = await Promise.all([getStats(), getOtherBases(), getOtherLedger()]);
  const needle = q.toLowerCase();
  const matches = needle ? all.filter((other) => other.id.toLowerCase().includes(needle)) : all;
  const pages = Math.max(1, Math.ceil(matches.length / OTHER_PER_PAGE));
  const page = Math.min(requested, pages);
  const releases = matches.slice((page - 1) * OTHER_PER_PAGE, page * OTHER_PER_PAGE);
  html(res, 200, notQwenPage({ stats, ledger, releases, total: matches.length, page, pages, q, oldest: all.at(-1)?.t ?? null }), { cache: PAGE_CACHE });
}

async function qwendexIndexRoute(res) {
  html(res, 200, qwendexIndexPage({ issues: ISSUES, months: await getMonths() }), { cache: PAGE_CACHE });
}

async function qwendexIssueRoute(res, month) {
  const issue = ISSUES.find((candidate) => candidate.month === month);
  if (!issue) {
    return notFound(res, {
      title: 'No issue for that month',
      message: 'The Qwendex is written up once a month, and there is no issue for that month.',
    });
  }
  const [summary, stats] = await Promise.all([summarizeMonth(month), getStats()]);
  html(res, 200, qwendexIssuePage({ issue, summary, updatedAt: stats?.generatedAt }), { cache: PAGE_CACHE });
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
    const stat = await fs.stat(file);
    const extension = path.extname(file);
    const cache = relative.startsWith('/data/') ? 'no-cache' : 'public, max-age=300';
    const gzipped = COMPRESSIBLE.has(extension) && stat.size > 1024 && /\bgzip\b/.test(String(res.req.headers['accept-encoding'] || ''));
    const headers = { ...validators(stat, gzipped ? '-gzip' : ''), Vary: 'Accept-Encoding' };
    // The client is up to date: say so without reading the file.
    if (isFresh(res.req, headers.ETag, headers['Last-Modified'])) {
      res.writeHead(304, { 'Cache-Control': cache, ...headers });
      return res.end();
    }
    const body = await fs.readFile(file);
    if (gzipped) {
      let hit = compressed.get(file);
      if (!hit || hit.mtimeMs !== stat.mtimeMs) {
        hit = { mtimeMs: stat.mtimeMs, body: gzipSync(body) };
        if (compressed.size >= COMPRESSED_LIMIT) compressed.delete(compressed.keys().next().value);
        compressed.set(file, hit);
      }
      return send(res, 200, TYPES[extension], hit.body, { cache, headers: { ...headers, 'Content-Encoding': 'gzip' } });
    }
    send(res, 200, TYPES[extension] || 'application/octet-stream', body, { cache, headers });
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
  // The conventional sitemap address leads to the index the build writes.
  if (pathname === '/sitemap.xml') return redirect(res, '/sitemaps.xml');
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

  if (pathname === '/not-qwen') return redirect(res, '/not-qwen/');
  if (pathname === '/not-qwen/') return notQwenRoute(res, url.searchParams);

  if (pathname === '/qwendex') return redirect(res, '/qwendex/');
  if (pathname === '/qwendex/') return qwendexIndexRoute(res);
  if (pathname.startsWith('/qwendex/')) {
    const rest = pathname.slice('/qwendex/'.length);
    if (!rest.endsWith('/')) return redirect(res, `/qwendex/${rest}/`);
    const month = rest.slice(0, -1);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return notFound(res, { title: 'No issue for that month', message: 'An issue lives at /qwendex/<year>-<month>/.' });
    }
    return qwendexIssueRoute(res, month);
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
