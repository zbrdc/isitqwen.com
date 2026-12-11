// Writes everything the site reads: the latest releases, the per-day archives,
// the tallies, the id index and base-model list the server uses, plus the
// sitemaps and the RSS feed.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeEvidence } from '../site/js/classify.js';
import { publishedIssues } from './qwendex.mjs';
import { readJson, readJsonl, writeJson } from './store.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://isitqwen.com';

export const FILES = {
  releases: path.join(ROOT, 'data', 'releases.jsonl'),
  stats: path.join(ROOT, 'data', 'stats.json'),
  state: path.join(ROOT, 'data', 'state.json'),
  lineage: path.join(ROOT, 'data', 'lineage.json'),
  others: path.join(ROOT, 'data', 'others.jsonl'), // the not-Qwen ledger; the ingest keeps it, the build only points at it
  siteData: path.join(ROOT, 'site', 'data'),
  site: path.join(ROOT, 'site'),
};

const LATEST_COUNT = 300;
const FEED_COUNT = 50;
const DAY_MS = 24 * 3600e3;

const top = (map, n) =>
  Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);

function bump(map, key) {
  map[key] = (map[key] || 0) + 1;
}

export const encodeId = (id) => id.split('/').map(encodeURIComponent).join('/');
export const modelPath = (id) => `/model/${encodeId(id)}`;
const xml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const looksLikeId = (value) => /^[^/\s]+\/[^/\s]+$/.test(value);

/** A release gets a page only when the evidence is more than its name. */
export const hasPage = (release) => Boolean(release.tier);

/** URL slug for a base model's hub page, e.g. Qwen/Qwen3-8B -> qwen3-8b. */
export function baseSlug(id) {
  const [org, name] = id.split('/');
  const text = org === 'Qwen' ? name : `${org}-${name}`;
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function buildBases(sorted) {
  const bases = new Map();
  for (const release of sorted) {
    const counted = new Set();
    for (const ev of release.ev) {
      const base = ev.tier === 'declared' ? ev.ref : ev.tier === 'lineage' ? ev.via : null;
      if (!base || !looksLikeId(base) || counted.has(base)) continue;
      counted.add(base);
      if (!bases.has(base)) bases.set(base, { id: base, slug: baseSlug(base), count: 0, relations: {}, latest: release.t });
      const entry = bases.get(base);
      entry.count += 1;
      if (ev.relation) bump(entry.relations, ev.relation);
      if (release.t > entry.latest) entry.latest = release.t;
    }
  }
  // Two ids can slugify alike; the later one (by id) takes a short hash.
  const owners = new Map();
  for (const id of [...bases.keys()].sort()) {
    const entry = bases.get(id);
    if (owners.has(entry.slug)) entry.slug = `${entry.slug}-${createHash('sha1').update(id).digest('hex').slice(0, 6)}`;
    owners.set(entry.slug, id);
  }
  return [...bases.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}

function sitemapUrlset(entries) {
  const urls = entries.map(({ loc, lastmod }) => `  <url><loc>${xml(loc)}</loc>${lastmod ? `<lastmod>${xml(lastmod)}</lastmod>` : ''}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

/**
 * @param changedDays  optional Set of UTC dates whose files must be rewritten;
 *                     omit it to rewrite every day (a full rebuild).
 */
export async function build({ changedDays } = {}) {
  const [records, stats, state] = await Promise.all([
    readJsonl(FILES.releases),
    readJson(FILES.stats, { trackingSince: null, days: {}, hours: {} }),
    readJson(FILES.state, { gaps: [] }),
  ]);
  // Newest first; if a model was appended twice, the later record wins.
  const sorted = [...new Map(records.map((r) => [r.id, r])).values()].sort(
    (a, b) => Date.parse(b.t) - Date.parse(a.t),
  );
  const generatedAt = new Date().toISOString();
  const today = generatedAt.slice(0, 10);

  await writeJson(path.join(FILES.siteData, 'latest.json'), {
    generatedAt,
    count: sorted.length,
    releases: sorted.slice(0, LATEST_COUNT),
  });

  const byDay = new Map();
  for (const release of sorted) {
    const date = release.t.slice(0, 10);
    if (!byDay.has(date)) byDay.set(date, []);
    byDay.get(date).push(release);
  }
  const dates = [...byDay.keys()].sort().reverse();

  const wanted = new Set(changedDays ?? byDay.keys());
  if (changedDays) {
    // An incremental build writes only the days that changed, so a day can be
    // missing on a new machine even though the archive has it. Write those too.
    for (const date of byDay.keys()) {
      if (wanted.has(date)) continue;
      const dayFile = path.join(FILES.siteData, 'days', `${date}.json`);
      const mapFile = path.join(FILES.site, 'sitemaps', `models-${date}.xml`);
      if (!(await exists(dayFile)) || !(await exists(mapFile))) wanted.add(date);
    }
  }

  for (const date of wanted) {
    const releases = byDay.get(date);
    if (!releases) continue;
    await writeJson(path.join(FILES.siteData, 'days', `${date}.json`), { date, count: releases.length, releases });
    await writeFile(
      path.join(FILES.site, 'sitemaps', `models-${date}.xml`),
      // Name-only pages are noindex, so they stay out of the sitemap.
      sitemapUrlset(releases.filter((r) => r.tier !== 'name').map((r) => ({ loc: ORIGIN + modelPath(r.id), lastmod: r.t.slice(0, 10) }))),
    );
  }

  // What the server needs to find a release by id and to list the archive.
  const dayCounts = {};
  const ids = {};
  for (const [date, releases] of byDay) {
    dayCounts[date] = releases.length;
    for (const release of releases) ids[release.id] = date;
  }
  await writeJson(path.join(FILES.siteData, 'index.json'), { generatedAt, dates, counts: dayCounts, ids });
  const bases = buildBases(sorted);
  await writeJson(path.join(FILES.siteData, 'bases.json'), { generatedAt, bases });
  await writeFile(
    path.join(FILES.site, 'sitemaps', 'bases.xml'),
    sitemapUrlset(bases.map((base) => ({ loc: `${ORIGIN}/base-model/qwen/${base.slug}/`, lastmod: base.latest.slice(0, 10) }))),
  );

  const ledgerDays = Object.keys(stats.days).sort().filter((date) => stats.days[date].otherBases);
  const otherBases = {};
  let otherDeclared = 0;
  let otherNone = 0;
  for (const date of ledgerDays) {
    const day = stats.days[date];
    otherDeclared += day.otherDeclared ?? 0;
    otherNone += day.otherNone ?? 0;
    for (const [id, count] of Object.entries(day.otherBases)) otherBases[id] = (otherBases[id] || 0) + count;
  }
  await writeJson(path.join(FILES.siteData, 'other-bases.json'), {
    generatedAt,
    since: ledgerDays[0] ?? null,
    declared: otherDeclared,
    none: otherNone,
    bases: Object.entries(otherBases)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([id, count]) => ({ id, count })),
  });

  // The same counts by month, for the Qwendex write-up.
  const otherByMonth = {};
  for (const date of ledgerDays) {
    const month = date.slice(0, 7);
    const entry = (otherByMonth[month] ??= { declared: 0, bases: {} });
    entry.declared += stats.days[date].otherDeclared ?? 0;
    for (const [id, count] of Object.entries(stats.days[date].otherBases)) entry.bases[id] = (entry.bases[id] || 0) + count;
  }
  await writeJson(path.join(FILES.siteData, 'other-bases-by-month.json'), { generatedAt, months: otherByMonth });

  const days = Object.keys(stats.days)
    .sort()
    .map((date) => ({ date, models: stats.days[date].models, qwen: stats.days[date].qwen }));
  const total = days.reduce((acc, d) => ({ models: acc.models + d.models, qwen: acc.qwen + d.qwen }), {
    models: 0,
    qwen: 0,
  });
  const todayCounts = days.at(-1) ?? { date: today, models: 0, qwen: 0 };

  const since24h = Date.now() - DAY_MS;
  const last24h = { models: 0, qwen: 0 };
  for (const [hour, counts] of Object.entries(stats.hours)) {
    if (Date.parse(hour) >= since24h) {
      last24h.models += counts.models;
      last24h.qwen += counts.qwen;
    }
  }

  // The last seven UTC days, today included.
  const weekStart = Date.parse(`${todayCounts.date}T00:00:00Z`) - 6 * DAY_MS;
  const week = { models: 0, qwen: 0, tiers: {}, relations: {}, bases: {}, orgs: {}, tasks: {} };
  for (const d of days) {
    if (Date.parse(`${d.date}T00:00:00Z`) >= weekStart) {
      week.models += d.models;
      week.qwen += d.qwen;
    }
  }
  for (const release of sorted) {
    if (Date.parse(release.t) < weekStart) continue;
    bump(week.tiers, release.tier);
    bump(week.orgs, release.id.split('/')[0]);
    bump(week.tasks, release.task || 'untagged');
    const relations = new Set();
    for (const ev of release.ev) {
      if (ev.relation) relations.add(ev.relation);
      if (ev.tier === 'declared' && ev.ref) bump(week.bases, ev.ref);
      if (ev.tier === 'lineage' && ev.via) bump(week.bases, ev.via);
    }
    for (const relation of relations) bump(week.relations, relation);
  }

  // One row per month, kept for good: the Qwendex is written from it.
  const monthTotals = new Map();
  for (const d of days) {
    const month = d.date.slice(0, 7);
    const totals = monthTotals.get(month) ?? { month, models: 0, qwen: 0, first: d.date, last: d.date };
    totals.models += d.models;
    totals.qwen += d.qwen;
    totals.last = d.date;
    monthTotals.set(month, totals);
  }
  await writeJson(path.join(FILES.siteData, 'months.json'), { generatedAt, months: [...monthTotals.values()] });

  await writeJson(path.join(FILES.siteData, 'stats.json'), {
    generatedAt,
    trackingSince: stats.trackingSince,
    lastReleaseAt: sorted[0]?.t ?? null,
    total,
    today: todayCounts,
    last24h,
    week: {
      models: week.models,
      qwen: week.qwen,
      tiers: top(week.tiers, 5),
      relations: top(week.relations, 5),
      topBases: top(week.bases, 10),
      topOrgs: top(week.orgs, 10),
      tasks: top(week.tasks, 8),
    },
    days: days.slice(-60),
    gaps: state.gaps,
  });

  // Sitemaps: the fixed pages, and one file per day of model pages.
  await writeFile(
    path.join(FILES.site, 'sitemap-pages.xml'),
    sitemapUrlset(
      ['', 'models/', 'base-model/qwen/', 'methodology/', 'about/', 'not-qwen/', 'qwendex/', ...publishedIssues().map((issue) => `qwendex/${issue.month}/`)].map((p) => ({ loc: `${ORIGIN}/${p}`, lastmod: today })),
    ),
  );
  await writeFile(
    path.join(FILES.site, 'sitemaps.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      `  <sitemap><loc>${ORIGIN}/sitemap-pages.xml</loc><lastmod>${today}</lastmod></sitemap>\n` +
      `  <sitemap><loc>${ORIGIN}/sitemaps/bases.xml</loc><lastmod>${today}</lastmod></sitemap>\n` +
      dates.map((date) => `  <sitemap><loc>${ORIGIN}/sitemaps/models-${date}.xml</loc><lastmod>${date}</lastmod></sitemap>`).join('\n') +
      `\n</sitemapindex>\n`,
  );

  // RSS: the newest releases, each with its evidence in one line.
  const items = sorted.slice(0, FEED_COUNT).map((release) => {
    const link = hasPage(release) ? ORIGIN + modelPath(release.id) : `https://huggingface.co/${encodeId(release.id)}`;
    const evidence = describeEvidence(release.ev[0]);
    return [
      '    <item>',
      `      <title>${xml(`${release.id} is Qwen`)}</title>`,
      `      <link>${xml(link)}</link>`,
      `      <guid isPermaLink="false">${xml(release.id)}</guid>`,
      `      <pubDate>${new Date(release.t).toUTCString()}</pubDate>`,
      `      <description>${xml(evidence)}</description>`,
      '    </item>',
    ].join('\n');
  });
  await writeFile(
    path.join(FILES.site, 'feed.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n` +
      `    <title>Is It Qwen?</title>\n    <link>${ORIGIN}/</link>\n` +
      `    <description>New model releases that are Qwen.</description>\n    <language>en</language>\n` +
      `    <lastBuildDate>${new Date(generatedAt).toUTCString()}</lastBuildDate>\n${items.join('\n')}\n  </channel>\n</rss>\n`,
  );

  return { releases: sorted.length, days: byDay.size };
}

const exists = (file) => fs.access(file).then(() => true, () => false);

async function writeFile(file, content) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, content);
  await fs.rename(tmp, file);
}

// `node src/build.mjs` rebuilds everything from the store.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { releases, days } = await build();
  console.log(`built site data: ${releases} releases across ${days} days`);
}
