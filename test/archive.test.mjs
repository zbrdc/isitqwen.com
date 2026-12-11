import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// listReleases reads site/data next to its own source file, so each test builds a
// small archive in a temporary folder and loads a copy of the module beside it.
// The real generated data is never touched.
const SOURCE = fileURLToPath(new URL('../src/archive.mjs', import.meta.url));

const release = (id, t) => ({
  id,
  t,
  c: t,
  task: 'text-generation',
  tier: 'declared',
  ev: [{ tier: 'declared', relation: 'finetune', ref: 'Qwen/Qwen3-8B' }],
  fp: null,
});

// Three days, each written newest first, as the build writes them.
const DAYS = {
  '2026-12-11': [
    release('acme/alpha-3', '2026-12-11T03:00:00.000Z'),
    release('acme/alpha-2', '2026-12-11T02:00:00.000Z'),
    release('acme/alpha-1', '2026-12-11T01:00:00.000Z'),
    release('other/beta-1', '2026-12-11T00:30:00.000Z'),
  ],
  '2026-12-10': [
    release('acme/alpha-9', '2026-12-10T02:00:00.000Z'),
    release('acme/alpha-8', '2026-12-10T01:00:00.000Z'),
    release('other/beta-2', '2026-12-10T00:30:00.000Z'),
  ],
  '2026-12-09': [
    release('acme/alpha-7', '2026-12-09T02:00:00.000Z'),
    release('other/beta-3', '2026-12-09T01:00:00.000Z'),
    release('other/beta-4', '2026-12-09T00:30:00.000Z'),
  ],
};

/** Load listReleases against a temporary archive. `damaged` names days whose file cannot be parsed. */
async function loadArchive(t, { damaged = [] } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'isitqwen-archive-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'src'));
  await fs.mkdir(path.join(root, 'site', 'data', 'days'), { recursive: true });
  await fs.copyFile(SOURCE, path.join(root, 'src', 'archive.mjs'));

  const dates = Object.keys(DAYS).sort().reverse();
  const counts = {};
  const ids = {};
  for (const date of dates) {
    const releases = DAYS[date];
    counts[date] = releases.length;
    for (const r of releases) ids[r.id] = date;
    const file = path.join(root, 'site', 'data', 'days', `${date}.json`);
    await fs.writeFile(file, damaged.includes(date) ? '{ this is not JSON' : JSON.stringify({ date, count: releases.length, releases }));
  }
  await fs.writeFile(path.join(root, 'site', 'data', 'index.json'), JSON.stringify({ generatedAt: null, dates, counts, ids }));

  const { listReleases } = await import(pathToFileURL(path.join(root, 'src', 'archive.mjs')).href);
  return listReleases;
}

const idsOf = (result) => result.releases.map((r) => r.id);

test('a search pages through its matches, newest first', async (t) => {
  const listReleases = await loadArchive(t);
  const pages = [];
  for (let page = 1; page <= 4; page++) {
    const result = await listReleases({ q: 'alpha', page, perPage: 2 });
    assert.equal(result.total, 6);
    assert.equal(result.windowed, false);
    pages.push(idsOf(result));
  }
  assert.deepEqual(pages, [
    ['acme/alpha-3', 'acme/alpha-2'],
    ['acme/alpha-1', 'acme/alpha-9'],
    ['acme/alpha-8', 'acme/alpha-7'],
    [],
  ]);
});

test('a search matches any part of an id, whatever its case', async (t) => {
  const listReleases = await loadArchive(t);
  assert.deepEqual(idsOf(await listReleases({ q: 'BETA' })), ['other/beta-1', 'other/beta-2', 'other/beta-3', 'other/beta-4']);
  assert.deepEqual(idsOf(await listReleases({ q: 'acme/alpha-9' })), ['acme/alpha-9']);
  const none = await listReleases({ q: 'zzz' });
  assert.deepEqual(none.releases, []);
  assert.equal(none.total, 0);
});

test('a broad search does not read the days its page does not need', async (t) => {
  // The oldest day is damaged. A search that reads every day with a match loses
  // its releases and undercounts; one that pages from the index never opens it.
  const listReleases = await loadArchive(t, { damaged: ['2026-12-09'] });
  const first = await listReleases({ q: 'alpha', page: 1, perPage: 2 });
  assert.equal(first.total, 6);
  assert.deepEqual(idsOf(first), ['acme/alpha-3', 'acme/alpha-2']);
  const last = await listReleases({ q: 'alpha', page: 3, perPage: 2 });
  assert.equal(last.total, 6);
  assert.deepEqual(idsOf(last), ['acme/alpha-8']);
});

test('the unfiltered list pages through the archive, newest first', async (t) => {
  const listReleases = await loadArchive(t);
  const first = await listReleases({ page: 1, perPage: 4 });
  assert.equal(first.total, 10);
  assert.deepEqual(idsOf(first), ['acme/alpha-3', 'acme/alpha-2', 'acme/alpha-1', 'other/beta-1']);
  const last = await listReleases({ page: 3, perPage: 4 });
  assert.deepEqual(idsOf(last), ['other/beta-3', 'other/beta-4']);
  assert.deepEqual((await listReleases({ page: 4, perPage: 4 })).releases, []);
});
