// Writes the JSON the site reads: the latest releases, the per-day archives, the tallies.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, readJsonl, writeJson } from './store.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  releases: path.join(ROOT, 'data', 'releases.jsonl'),
  stats: path.join(ROOT, 'data', 'stats.json'),
  state: path.join(ROOT, 'data', 'state.json'),
  lineage: path.join(ROOT, 'data', 'lineage.json'),
  siteData: path.join(ROOT, 'site', 'data'),
};

const LATEST_COUNT = 300;
const DAY_MS = 24 * 3600e3;

const top = (map, n) =>
  Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);

function bump(map, key) {
  map[key] = (map[key] || 0) + 1;
}

/**
 * @param changedDays  optional Set of UTC dates whose archive file must be rewritten;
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
  for (const date of changedDays ?? byDay.keys()) {
    const releases = byDay.get(date);
    if (!releases) continue;
    await writeJson(path.join(FILES.siteData, 'days', `${date}.json`), {
      date,
      count: releases.length,
      releases,
    });
  }

  const days = Object.keys(stats.days)
    .sort()
    .map((date) => ({ date, models: stats.days[date].models, qwen: stats.days[date].qwen }));
  const total = days.reduce((acc, d) => ({ models: acc.models + d.models, qwen: acc.qwen + d.qwen }), {
    models: 0,
    qwen: 0,
  });
  const today = days.at(-1) ?? { date: generatedAt.slice(0, 10), models: 0, qwen: 0 };

  const since24h = Date.now() - DAY_MS;
  const last24h = { models: 0, qwen: 0 };
  for (const [hour, counts] of Object.entries(stats.hours)) {
    if (Date.parse(hour) >= since24h) {
      last24h.models += counts.models;
      last24h.qwen += counts.qwen;
    }
  }

  // The last seven UTC days, today included.
  const weekStart = Date.parse(`${today.date}T00:00:00Z`) - 6 * DAY_MS;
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

  await writeJson(path.join(FILES.siteData, 'stats.json'), {
    generatedAt,
    trackingSince: stats.trackingSince,
    lastReleaseAt: sorted[0]?.t ?? null,
    total,
    today,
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

  return { releases: sorted.length, days: byDay.size };
}

// `node src/build.mjs` rebuilds everything from the store.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { releases, days } = await build();
  console.log(`built site data: ${releases} releases across ${days} days`);
}
