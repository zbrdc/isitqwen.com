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
  getDay,
  getIndex,
  getOtherBases,
  getOtherLedger,
  getMonths,
  getOfficial,
  getStats,
  listReleases,
  relatedReleases,
  summarizeMonth,
} from './archive.mjs';
import { rssXml } from './build.mjs';
import { ISSUES } from './qwendex.mjs';
import { describeEvidence, parseModelId } from '../site/js/classify.js';
import {
  aboutPage,
  archivePage,
  badgeSvg,
  baseHubPage,
  basePage,
  dayPage,
  homePage,
  methodologyPage,
  modelPage,
  noEvidencePage,
  notFoundPage,
  notQwenPage,
  officialPage,
  qwendexIndexPage,
  qwendexIssuePage,
  releasesIndexPage,
} from './render.mjs';
import { classifyLive, LiveBusy } from './live.mjs';
import { cardPng } from './ogimage.mjs';
import { looksLikeSecret } from './util.mjs';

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
const HOME_FEED = 50;
const DAY_PER_PAGE = 100;
const COMPRESSIBLE = new Set(['.json']); // the web server compresses the other text types itself
const COMPRESSED_LIMIT = 24;
const compressed = new Map(); // file -> { mtimeMs, body }
const CARD_LIMIT = 500;
const cards = new Map(); // id -> { at, ttl, body }

// A minimal access log. The hosting panel's own access log does not see this
// app's traffic, and without it the crawlers behind AI assistants are invisible.
const ACCESS_LOG =
  process.env.ACCESS_LOG || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'access.log');
const ACCESS_MAX_BYTES = 10 * 1024 * 1024;
const accessLines = [];
let accessTimer = null;
let accessChain = Promise.resolve();

function logAccess(req, status, bytes) {
  const pathname = String(req.url).split('?')[0];
  // Health checks and the data the page itself loads would drown everything else.
  if (pathname === '/api/ping' || pathname.startsWith('/data/')) return;
  const agent = String(req.headers['user-agent'] || '-')
    .replace(/\s+/g, ' ')
    .slice(0, 200);
  accessLines.push(
    `${new Date().toISOString()}\t${req.method}\t${String(req.url).slice(0, 200)}\t${status}\t${bytes}\t${agent}\n`,
  );
  if (accessLines.length >= 200) flushAccess();
  else if (!accessTimer) accessTimer = setTimeout(flushAccess, 1000);
}

function flushAccess() {
  clearTimeout(accessTimer);
  accessTimer = null;
  const lines = accessLines.splice(0);
  if (lines.length === 0) return;
  accessChain = accessChain.then(async () => {
    try {
      const stat = await fs.stat(ACCESS_LOG).catch(() => null);
      if (stat && stat.size > ACCESS_MAX_BYTES) await fs.rename(ACCESS_LOG, `${ACCESS_LOG}.1`).catch(() => {});
      await fs.appendFile(ACCESS_LOG, lines.join(''));
    } catch (err) {
      console.error(`cannot write the access log: ${err.message}`);
    }
  });
}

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
  logAccess(res.req, status, buffer.length);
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
  // An id shaped like a credential is neither checked nor echoed back.
  if (!/^[^/]+\/[^/]+$/.test(id) || looksLikeSecret(id)) {
    return notFound(res, { title: 'No such model', message: 'A model page lives at /model/<organisation>/<name>.' });
  }
  const release = await findRelease(id);
  if (release) {
    html(res, 200, modelPage(release, await relatedReleases(release)), { cache: PAGE_CACHE });
    return;
  }
  // Hugging Face ids are case-sensitive; a mistyped capitalisation still leads to the page.
  const canonical = await canonicalId(id);
  if (canonical) return redirect(res, `/model/${canonical}`);

  // Not in the archive: ask Hugging Face now, so every public model has a verdict.
  let live;
  try {
    live = await classifyLive(id);
  } catch (err) {
    if (err instanceof LiveBusy) {
      return html(res, 503, notFoundPage({ title: 'Busy', message: 'Too many models are being checked at once. Try again in a moment.', checkId: id }), {
        headers: { 'Retry-After': '30' },
      });
    }
    throw err;
  }
  if (live.status === 'missing') {
    return notFound(res, {
      title: 'No such model',
      message: `${id} is not a public model on Hugging Face, so there is nothing to check.`,
      checkId: id,
    });
  }
  if (live.status === 'error') {
    return html(res, 503, notFoundPage({ title: 'Hugging Face could not be reached', message: `${id} could not be checked just now. Try again in a moment.`, checkId: id }), {
      headers: { 'Retry-After': '60' },
    });
  }
  // A live page is an answer, so it is cached for longer than an archived one.
  if (live.status === 'none') return html(res, 200, noEvidencePage({ id, ...live }), { cache: 'public, max-age=900' });
  html(res, 200, modelPage(live.release, []), { cache: 'public, max-age=900' });
}

async function homeRoute(res, params) {
  // A link to one check previews that model's card, never the site's own "Yes."
  const checkId = parseModelId(params.get('check') || '');
  const [latest, stats, rest, official] = await Promise.all([
    listReleases({ perPage: HOME_FEED }),
    getStats(),
    getOtherBases(),
    getOfficial(),
  ]);
  html(
    res,
    200,
    homePage({
      latest,
      stats,
      rest,
      view: params.get('view') === 'rest' ? 'rest' : 'qwen',
      checkId,
      officialNewest: official?.releases?.[0] ?? null,
    }),
    { cache: PAGE_CACHE },
  );
}

/** The newest releases for one base model or one publisher, as RSS: a way to watch either. */
async function feedRoute(res, params) {
  const base = (params.get('base') || '').trim();
  const org = (params.get('org') || '').trim();
  const key = base || org;
  const shape = base ? /^[^/\s]+\/[^/\s]+$/ : /^[^/\s]+$/;
  if (!key || !shape.test(key) || looksLikeSecret(key)) {
    return notFound(res, {
      title: 'No such feed',
      message: 'A feed of one base model lives at /feed.xml?base=<organisation>/<name>, and of one publisher at /feed.xml?org=<organisation>.',
    });
  }
  const { releases } = await listReleases({ perPage: PER_PAGE, maxDays: 60, ...(base ? { base } : { org }) });
  send(
    res,
    200,
    'application/rss+xml; charset=utf-8',
    rssXml({
      releases,
      title: base ? `${base} fine-tunes | Is It Qwen?` : `${org} on Is It Qwen?`,
      description: base ? `New model releases based on ${base}.` : `New Qwen releases published by ${org}.`,
      link: `https://${CANONICAL_HOST}/models/?${base ? `base=${encodeURIComponent(base)}` : `org=${encodeURIComponent(org)}`}`,
      generatedAt: new Date().toISOString(),
    }),
    { cache: PAGE_CACHE },
  );
}

/** Every model the Qwen organisation itself has published. */
async function officialRoute(res) {
  const official = await getOfficial();
  html(res, 200, officialPage({ releases: official?.releases ?? [] }), { cache: PAGE_CACHE });
}

async function releasesIndexRoute(res) {
  const [index, stats] = await Promise.all([getIndex(), getStats()]);
  const days = index.dates.map((date) => ({ date, count: index.counts[date] ?? 0 }));
  html(
    res,
    200,
    releasesIndexPage({
      days,
      stats,
      trackingSince: stats?.trackingSince,
      officialSince: index.officialSince ?? null,
    }),
    { cache: PAGE_CACHE },
  );
}

async function dayRoute(res, date, params) {
  const index = await getIndex();
  if (!index.dates.includes(date)) {
    return notFound(res, {
      title: 'No record for that day',
      message: `There is no record of Qwen releases on ${date}.`,
    });
  }
  const [day, stats] = await Promise.all([getDay(date), getStats()]);
  const releases = day?.releases ?? [];
  const pages = Math.max(1, Math.ceil(releases.length / DAY_PER_PAGE));
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  if (page > pages) {
    return notFound(res, {
      title: 'No such page of that day',
      message: `${date} has ${pages} ${pages === 1 ? 'page' : 'pages'} of releases. Page ${page} does not exist.`,
    });
  }
  const at = index.dates.indexOf(date);
  const statsDay = (stats?.days ?? []).find((entry) => entry.date === date) ?? null;
  html(
    res,
    200,
    dayPage({
      date,
      releases: releases.slice((page - 1) * DAY_PER_PAGE, page * DAY_PER_PAGE),
      total: releases.length,
      page,
      pages,
      next: index.dates[at - 1] ?? null,
      prev: index.dates[at + 1] ?? null,
      statsDay,
      trackingSince: stats?.trackingSince,
      officialOnly: Boolean(stats?.trackingSince && date < stats.trackingSince.slice(0, 10) && releases.every((release) => release.tier === 'official')),
    }),
    { cache: PAGE_CACHE },
  );
}

/**
 * What a search probably means when it is not a model id: a base model or a
 * publisher. The archive search matches ids only, so without this a search for
 * a base model misses every fine-tune of it.
 */
function suggest(q, index, bases) {
  if (!q) return [];
  const needle = q.toLowerCase();
  const found = [];
  for (const base of bases) {
    if (base.id.toLowerCase().includes(needle)) found.push({ kind: 'base', id: base.id, slug: base.slug, count: base.count });
  }
  const orgs = new Map();
  for (const id of index.idDates.keys()) {
    const cut = id.indexOf('/');
    if (cut < 0) continue;
    const org = id.slice(0, cut);
    if (org.toLowerCase().includes(needle)) orgs.set(org, (orgs.get(org) ?? 0) + 1);
  }
  for (const [id, count] of orgs) found.push({ kind: 'org', id, count });
  return found.sort((a, b) => b.count - a.count).slice(0, 3);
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
  const [index, bases] = await Promise.all([getIndex(), getBases()]);
  const days = index.dates.slice(0, 14).map((date) => ({ date, count: index.counts[date] ?? 0 }));
  html(
    res,
    200,
    archivePage({
      result,
      page,
      perPage: PER_PAGE,
      params: query,
      days,
      officialCount: index.official ?? 0,
      suggestions: suggest(query.q, index, bases),
    }),
  );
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

async function cardRoute(res, id) {
  if (!/^[^/]+\/[^/]+$/.test(id) || looksLikeSecret(id)) return notFound(res, { title: 'No such model', message: 'A model page lives at /model/<organisation>/<name>.' });
  const cached = cards.get(id);
  if (cached) {
    // A card holds its verdict for as long as a live one does.
    if (Date.now() - cached.at < cached.ttl) return send(res, 200, 'image/png', cached.body, { cache: `public, max-age=${cached.ttl / 1000}` });
    cards.delete(id);
  }

  let verdict;
  let detail;
  const release = await findRelease(id);
  if (release) {
    verdict = release.tier === 'name' ? 'name' : 'yes';
    detail = describeEvidence(release.ev[0]);
  } else {
    const canonical = await canonicalId(id);
    if (canonical) return redirect(res, `/og/${canonical}.png`);
    let live;
    try {
      live = await classifyLive(id);
    } catch {
      live = { status: 'error' };
    }
    if (live.status === 'ok') {
      verdict = live.release.tier === 'name' ? 'name' : 'yes';
      detail = describeEvidence(live.release.ev[0]);
    } else if (live.status === 'none') {
      verdict = 'none';
      const bases = (live.model?.bases ?? []).map((base) => base.id);
      detail = bases.length ? `declares ${bases.join(' and ')} as its base model` : 'declares no base model';
    } else if (live.status === 'missing') {
      verdict = 'missing';
      detail = 'no public model at this address';
    } else {
      // No verdict is a verdict of its own: never fall back to the site's "Yes."
      verdict = 'unknown';
      detail = 'could not be checked just now';
    }
  }

  // A card that says "not checked" is out of date as soon as Hugging Face answers.
  const ttl = verdict === 'unknown' ? 60e3 : 3600e3;
  const body = cardPng({ id, verdict, detail });
  if (cards.size >= CARD_LIMIT) cards.delete(cards.keys().next().value);
  cards.set(id, { at: Date.now(), ttl, body });
  send(res, 200, 'image/png', body, { cache: `public, max-age=${ttl / 1000}` });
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
    // The JSON is fetched by scripts; it is not a page to index.
    if (relative.startsWith('/data/')) headers['X-Robots-Tag'] = 'noindex';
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

  if (pathname === '/') return homeRoute(res, url.searchParams);

  if (pathname.startsWith('/model/')) {
    const rest = pathname.slice('/model/'.length);
    const id = rest.replace(/\/+$/, '');
    if (id !== rest) return redirect(res, `/model/${id}`);
    return modelRoute(res, id);
  }
  // The conventional sitemap address leads to the index the build writes.
  if (pathname === '/sitemap.xml') return redirect(res, '/sitemaps.xml');
  // The site-wide feed is a file; with a base it is this month's releases on that base.
  if (pathname === '/feed.xml' && (url.searchParams.get('base') || url.searchParams.get('org'))) return feedRoute(res, url.searchParams);
  if (pathname === '/qwen') return redirect(res, '/qwen/');
  if (pathname === '/qwen/') return officialRoute(res);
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

  if (pathname === '/about') return redirect(res, '/about/');
  if (pathname === '/about/') return html(res, 200, aboutPage(), { cache: PAGE_CACHE });

  if (pathname === '/methodology') return redirect(res, '/methodology/');
  if (pathname === '/methodology/') {
    const stats = await getStats();
    return html(res, 200, methodologyPage({ stats }), { cache: PAGE_CACHE });
  }

  if (pathname === '/releases') return redirect(res, '/releases/');
  if (pathname === '/releases/') return releasesIndexRoute(res);
  if (pathname.startsWith('/releases/')) {
    const rest = pathname.slice('/releases/'.length);
    if (!rest.endsWith('/')) return redirect(res, `/releases/${rest}/`);
    const date = rest.slice(0, -1);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return notFound(res, { title: 'No such day', message: 'A day lives at /releases/<year>-<month>-<day>/.' });
    }
    return dayRoute(res, date, url.searchParams);
  }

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

  if (pathname.startsWith('/og/') && pathname.endsWith('.png')) return cardRoute(res, pathname.slice('/og/'.length, -'.png'.length));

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
