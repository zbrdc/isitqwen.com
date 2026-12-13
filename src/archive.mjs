// Read access to the generated data, for the pages the server renders.
// Everything is read from disk with an mtime check, so an hourly rebuild is
// picked up without restarting the app.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'site', 'data');
const CACHE_LIMIT = 40;

const cache = new Map();

async function readJson(file) {
  let stat;
  try {
    stat = await fs.stat(file);
  } catch {
    return null;
  }
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === stat.mtimeMs) return hit.value;
  let value;
  try {
    value = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    console.error(`cannot read ${file}: ${err.message}`);
    return hit ? hit.value : null;
  }
  if (cache.size >= CACHE_LIMIT && !cache.has(file)) cache.delete(cache.keys().next().value);
  cache.set(file, { mtimeMs: stat.mtimeMs, value });
  return value;
}

const EMPTY_INDEX = { generatedAt: null, dates: [], counts: {}, ids: {}, idDates: new Map() };

export async function getIndex() {
  const index = (await readJson(path.join(DATA, 'index.json'))) ?? EMPTY_INDEX;
  if (!index.idDates) index.idDates = new Map(Object.entries(index.ids));
  if (!index.lowerIds) index.lowerIds = new Map(Object.keys(index.ids ?? {}).map((id) => [id.toLowerCase(), id]));
  return index;
}

export const getDay = (date) => readJson(path.join(DATA, 'days', `${date}.json`));
export const getOfficial = () => readJson(path.join(DATA, 'official.json'));
export const getStats = () => readJson(path.join(DATA, 'stats.json'));

const LEDGER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'others.jsonl');
let ledgerCache = null; // { mtimeMs, value }

/** The rolling ledger of uploads with no Qwen evidence, newest first. */
export async function getOtherLedger() {
  let stat;
  try {
    stat = await fs.stat(LEDGER);
  } catch {
    return [];
  }
  if (ledgerCache && ledgerCache.mtimeMs === stat.mtimeMs) return ledgerCache.value;
  const value = [];
  try {
    for (const line of (await fs.readFile(LEDGER, 'utf8')).split('\n')) {
      if (!line.trim()) continue;
      try {
        value.push(JSON.parse(line));
      } catch {
        // A damaged line costs one upload, not the whole page.
      }
    }
  } catch (err) {
    console.error(`cannot read ${LEDGER}: ${err.message}`);
    return ledgerCache ? ledgerCache.value : [];
  }
  ledgerCache = { mtimeMs: stat.mtimeMs, value };
  return value;
}
export const getOtherBases = () => readJson(path.join(DATA, 'other-bases.json'));

export const getOtherBasesByMonth = () => readJson(path.join(DATA, 'other-bases-by-month.json'));
export const getMonths = () => readJson(path.join(DATA, 'months.json'));

export async function getBases() {
  return (await readJson(path.join(DATA, 'bases.json')))?.bases ?? [];
}

export async function findRelease(id) {
  const date = (await getIndex()).idDates.get(id);
  if (!date) return null;
  const day = await getDay(date);
  return day?.releases.find((release) => release.id === id) ?? null;
}

/**
 * The archive's spelling of an id that differs only in capitalisation, or null.
 * Hugging Face ids are case-sensitive, so this only rescues a mistyped address.
 */
export async function canonicalId(id) {
  const hit = (await getIndex()).lowerIds.get(id.toLowerCase());
  return hit && hit !== id ? hit : null;
}

/**
 * List releases, newest first.
 *
 * Without a filter or search this is a plain slice of the archive. With one, the
 * day files are scanned back up to `maxDays` days, so the count is for that
 * window rather than all time (`windowed` says so).
 */
export async function listReleases({ page = 1, perPage = 50, q, base, org, tier, task, maxDays = 30 } = {}) {
  const index = await getIndex();
  const skip = (Math.max(1, page) - 1) * perPage;

  if (q) {
    const needle = q.toLowerCase();
    // The index already holds every id and the day it is filed under, so the
    // matches are counted and paged from the index alone. Only the days that
    // hold the requested page are read; a broad search no longer reads the
    // whole archive to show one page of it.
    const idsByDate = new Map(); // date -> matching ids, in index order
    let total = 0;
    for (const [id, date] of index.idDates) {
      if (!id.toLowerCase().includes(needle)) continue;
      total += 1;
      if (!idsByDate.has(date)) idsByDate.set(date, []);
      idsByDate.get(date).push(id);
    }
    const releases = [];
    let offset = 0;
    for (const date of index.dates) {
      const ids = idsByDate.get(date);
      if (!ids) continue;
      if (offset + ids.length <= skip) {
        offset += ids.length;
        continue;
      }
      const wanted = new Set(ids);
      const day = await getDay(date);
      for (const release of day?.releases ?? []) {
        if (!wanted.has(release.id)) continue;
        if (offset >= skip && releases.length < perPage) releases.push(release);
        offset += 1;
      }
      if (releases.length >= perPage) break;
    }
    return { releases, total, windowed: false };
  }

  const filtered = Boolean(base || org || tier || task);
  if (!filtered) {
    let total = 0;
    for (const date of index.dates) total += index.counts[date] ?? 0;
    const releases = [];
    let offset = 0;
    for (const date of index.dates) {
      const count = index.counts[date] ?? 0;
      if (offset + count <= skip) {
        offset += count;
        continue;
      }
      const day = await getDay(date);
      if (day) {
        for (const release of day.releases) {
          if (offset >= skip && releases.length < perPage) releases.push(release);
          offset += 1;
        }
      } else {
        offset += count;
      }
      if (releases.length >= perPage) break;
    }
    return { releases, total, windowed: false };
  }

  const matches = (release) =>
    (!tier || release.tier === tier) &&
    (!task || (release.task || 'untagged') === task) &&
    (!org || release.id.startsWith(`${org}/`)) &&
    (!base || release.ev.some((ev) => ev.ref === base || ev.via === base));

  const releases = [];
  let found = 0;
  let scanned = 0;
  for (const date of index.dates) {
    if (scanned >= maxDays) break;
    const day = await getDay(date);
    scanned += 1;
    for (const release of day?.releases ?? []) {
      if (!matches(release)) continue;
      found += 1;
      if (found > skip && releases.length < perPage) releases.push(release);
    }
    if (releases.length >= perPage && found > skip + perPage) break;
  }
  return { releases, total: found, windowed: scanned < index.dates.length };
}

/**
 * Everything the Qwendex says about one month (`YYYY-MM`): the uploads checked
 * and the Qwen share from the daily tallies, and the breakdown of the releases
 * from the archive.
 */
export async function summarizeMonth(month) {
  const [index, months, stats, otherMonths] = await Promise.all([getIndex(), getMonths(), getStats(), getOtherBasesByMonth()]);
  const totals = months?.months.find((m) => m.month === month) ?? null;
  const dates = index.dates.filter((date) => date.startsWith(month)).sort();
  const tiers = {};
  const relations = {};
  const bases = {};
  const orgs = {};
  let releases = 0;
  let withBase = 0;

  for (const date of dates) {
    const day = await getDay(date);
    for (const release of day?.releases ?? []) {
      releases += 1;
      tiers[release.tier] = (tiers[release.tier] || 0) + 1;
      orgs[release.id.split('/')[0]] = (orgs[release.id.split('/')[0]] || 0) + 1;
      const counted = new Set();
      const kinds = new Set();
      for (const ev of release.ev) {
        if (ev.relation) kinds.add(ev.relation);
        const base = ev.tier === 'declared' ? ev.ref : ev.tier === 'lineage' ? ev.via : null;
        if (base && !counted.has(base)) {
          counted.add(base);
          bases[base] = (bases[base] || 0) + 1;
        }
      }
      for (const kind of kinds) relations[kind] = (relations[kind] || 0) + 1;
      if (counted.size > 0) withBase += 1;
    }
  }

  // The other side of the month: base models named by uploads with no Qwen evidence.
  const otherMonth = otherMonths?.months?.[month] ?? null;
  const otherBases = { ...(otherMonth?.bases ?? {}) };
  const otherWithBase = otherMonth?.declared ?? 0;

  const byCount = (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]);
  const checked = totals?.models ?? 0;
  const qwen = totals?.qwen ?? 0;
  return {
    month,
    first: totals?.first ?? null,
    last: totals?.last ?? null,
    checked,
    qwen,
    share: checked > 0 ? (100 * qwen) / checked : 0,
    releases,
    tiers,
    relations,
    bases: Object.entries(bases).sort(byCount).slice(0, 10).map(([id, count]) => ({ id, count })),
    baseCount: Object.keys(bases).length,
    withBase,
    orgs: Object.entries(orgs).sort(byCount).slice(0, 10).map(([id, count]) => ({ id, count })),
    publisherCount: Object.keys(orgs).length,
    oneOff: Object.values(orgs).filter((count) => count === 1).length,
    otherBases: Object.entries(otherBases).sort(byCount).slice(0, 10).map(([id, count]) => ({ id, count })),
    otherBaseCount: Object.keys(otherBases).length,
    otherWithBase,
    days: (stats?.days ?? []).filter((d) => d.date.startsWith(month)),
  };
}

/** Releases from the same day that share a base model, then the same publisher. */
export async function relatedReleases(release, limit = 6) {
  const day = await getDay(release.t.slice(0, 10));
  if (!day) return [];
  const bases = new Set(release.ev.map((ev) => ev.ref).filter(Boolean));
  const org = `${release.id.split('/')[0]}/`;
  const sameBase = [];
  const sameOrg = [];
  for (const other of day.releases) {
    if (other.id === release.id) continue;
    if (other.ev.some((ev) => bases.has(ev.ref))) sameBase.push(other);
    else if (other.id.startsWith(org)) sameOrg.push(other);
  }
  return [...sameBase, ...sameOrg].slice(0, limit);
}
