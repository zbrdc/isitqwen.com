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
  return index;
}

export const getDay = (date) => readJson(path.join(DATA, 'days', `${date}.json`));
export const getStats = () => readJson(path.join(DATA, 'stats.json'));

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
    const dates = new Set();
    for (const [id, date] of index.idDates) {
      if (id.toLowerCase().includes(needle)) dates.add(date);
    }
    const matched = [];
    for (const date of dates) {
      const day = await getDay(date);
      for (const release of day?.releases ?? []) {
        if (release.id.toLowerCase().includes(needle)) matched.push(release);
      }
    }
    matched.sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
    return { releases: matched.slice(skip, skip + perPage), total: matched.length, windowed: false };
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
