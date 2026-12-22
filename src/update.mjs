#!/usr/bin/env node
// One ingest run: fetch the newest models, classify the ones not seen before,
// append the Qwen ones to the store, and rebuild the site's data files.
//
// Run it hourly. The API returns at most 1000 models and cannot page back in
// time, and 1000 models is roughly seven hours of uploads, so there is slack for
// a few missed runs. A longer outage leaves a gap, which is recorded in the stats.
import { classify, fingerprintFacts, isQwenId, resolveQwenAncestry } from '../site/js/classify.js';
import { build, FILES } from './build.mjs';
import { getBases, getFingerprint, listNewest } from './hf.mjs';
import { newOfficialReleases } from './official.mjs';
import { emptyDay, publicEvidence, recordModel } from './stats.mjs';
import { appendJsonl, readJson, readJsonl, writeJson, writeJsonl } from './store.mjs';
import { looksLikeSecret, mapLimit } from './util.mjs';

const FETCH_LIMIT = Number(process.env.FETCH_LIMIT) || 1000;
const FINGERPRINT_CONCURRENCY = 8;
const BACKFILL_LIMIT = 400; // stored releases re-probed for facts per run
const OTHER_KEEP = 5000; // uploads with no Qwen evidence kept for the "not Qwen" page
const NEGATIVE_TTL_MS = 24 * 3600e3; // how long to remember "this base declares nothing"
const HOURS_KEPT = 14 * 24;
const MARGIN_MS = 5 * 60 * 1000;

const dayKey = (iso) => iso.slice(0, 10);
const hourKey = (iso) => `${iso.slice(0, 13)}:00Z`;
const warn = (message) => console.warn(`warning: ${message}`);

async function main() {
  const started = Date.now();
  const [state, stats, lineageCache, stored, storedOthers] = await Promise.all([
    readJson(FILES.state, { seen: [], coveredFrom: null, coveredTo: null, lastRunAt: null, gaps: [] }),
    readJson(FILES.stats, { trackingSince: null, days: {}, hours: {} }),
    readJson(FILES.lineage, {}),
    readJsonl(FILES.releases),
    readJsonl(FILES.others),
  ]);
  const storedIds = new Set(stored.map((r) => r.id));

  const fetched = await listNewest(FETCH_LIMIT);
  if (fetched.length === 0) throw new Error('Hugging Face returned no models');
  const times = fetched.map((m) => Date.parse(m.createdAt));
  const oldest = fetched[times.indexOf(Math.min(...times))].createdAt;
  const newest = fetched[times.indexOf(Math.max(...times))].createdAt;

  // New = not in the previous fetch, and not older than what that fetch already covered.
  const seen = new Set(state.seen);
  const floor = state.coveredFrom ? Date.parse(state.coveredFrom) - MARGIN_MS : -Infinity;
  const fresh = fetched
    .filter(
      (m) =>
        !seen.has(m.id) &&
        Date.parse(m.createdAt) > floor &&
        !looksLikeSecret(m.id) &&
        !m.bases.some((base) => looksLikeSecret(base.id)),
    )
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  // Follow the base-model chain of bases that are not themselves named Qwen.
  const lineage = new Map(Object.entries(lineageCache));
  const lookupBases = async (id) => {
    const hit = lineage.get(id);
    if (hit && (hit.bases?.length || Date.now() - hit.at < NEGATIVE_TTL_MS)) return hit.bases;
    let bases;
    try {
      bases = await getBases(id);
    } catch (err) {
      warn(`could not read base ${id}: ${err.message}`);
      return null;
    }
    lineage.set(id, { bases, at: Date.now() });
    return bases;
  };
  const baseIds = [
    ...new Set(fresh.flatMap((m) => m.bases.map((b) => b.id)).filter((id) => !isQwenId(id))),
  ];
  const ancestry = await resolveQwenAncestry(baseIds, lookupBases, { cache: lineage });

  // Read the config of every new model: the fingerprint is the evidence for the
  // ones that declare nothing, it overrides a base that is declared as something
  // else, and its facts go on the page of anything labelled.
  const candidates = fresh;
  await mapLimit(candidates, FINGERPRINT_CONCURRENCY, async (m) => {
    m.fingerprint = await getFingerprint(m.id);
  });

  const checkedAt = new Date().toISOString();
  const records = [];
  const others = [];
  const changedDays = new Set();
  for (const model of fresh) {
    const result = classify(model, { lineage: ancestry });
    const date = dayKey(model.createdAt);

    const day = (stats.days[date] ??= emptyDay());
    recordModel(day, model, result);
    const hour = (stats.hours[hourKey(model.createdAt)] ??= { models: 0, qwen: 0 });
    hour.models += 1;
    if (result.verdict === 'yes') hour.qwen += 1;

    if (result.verdict !== 'yes') {
      // Kept so the "not Qwen" page can say what each upload declares, and from where.
      others.push({
        id: model.id,
        t: model.createdAt,
        c: checkedAt,
        ...(model.bases.length > 0 ? { b: [...new Set(model.bases.map((base) => base.id))] } : {}),
        ...(model.fingerprint
          ? { cf: model.fingerprint.file, mt: model.fingerprint.modelType, ar: model.fingerprint.architectures[0] }
          : {}),
      });
    } else if (!storedIds.has(model.id)) {
      records.push({
        id: model.id,
        t: model.createdAt,
        c: checkedAt,
        task: model.task || null,
        tier: result.tier,
        ev: publicEvidence(result.evidence),
        fp: fingerprintFacts(model.fingerprint),
        // A fingerprint that overrode a declared base: the page shows both.
        ...(result.tier === 'fingerprint' && model.bases.length > 0 ? { b: model.bases.map((base) => base.id) } : {}),
      });
      changedDays.add(date);
    }
  }

  // The Qwen organisation's own releases. They are archived but not counted in
  // the daily tallies: the Qwendex measures the stream of uploads, and this is
  // the publisher's back catalogue. A failure here must not cost the hour's feed.
  const archived = new Set([...storedIds, ...records.map((r) => r.id)]);
  const qwen = records.length; // the stream's Qwen releases; the publisher's are counted apart
  let official = 0;
  try {
    for (const record of await newOfficialReleases({ storedIds: archived })) {
      records.push(record);
      changedDays.add(dayKey(record.t));
      official += 1;
    }
  } catch (err) {
    warn(`could not read the Qwen organisation's releases: ${err.message}`);
  }

  // Releases stored before facts were collected get one probe, a few per run.
  const missing = stored.filter((r) => !('fp' in r)).slice(0, BACKFILL_LIMIT);
  await mapLimit(missing, FINGERPRINT_CONCURRENCY, async (record) => {
    record.fp = fingerprintFacts(await getFingerprint(record.id));
    record.c ??= new Date().toISOString();
    changedDays.add(dayKey(record.t));
  });

  // A hole between where the last fetch ended and where this one starts: models
  // created in between are in neither fetch. Overlap alone is not a gap.
  if (state.coveredTo && Date.parse(oldest) > Date.parse(state.coveredTo) + MARGIN_MS) {
    state.gaps.push({ from: state.coveredTo, to: oldest });
    warn(`gap in coverage from ${state.coveredTo} to ${oldest}`);
  }
  state.seen = fetched.filter((m) => !looksLikeSecret(m.id)).map((m) => m.id);
  state.coveredFrom = oldest;
  state.coveredTo = newest;
  state.lastRunAt = checkedAt;
  stats.trackingSince ??= oldest;

  const hourCut = hourKey(new Date(Date.now() - HOURS_KEPT * 3600e3).toISOString());
  for (const key of Object.keys(stats.hours)) {
    if (key < hourCut) delete stats.hours[key];
  }

  // The archive is the one thing that cannot be re-fetched, so it goes first.
  if (missing.length > 0) await writeJsonl(FILES.releases, [...stored, ...records]);
  else await appendJsonl(FILES.releases, records);
  // The other side of the ledger is a rolling window, newest first.
  const recentOthers = [...new Map([...storedOthers, ...others].map((r) => [r.id, r])).values()]
    .sort((a, b) => Date.parse(b.t) - Date.parse(a.t))
    .slice(0, OTHER_KEEP);
  await writeJsonl(FILES.others, recentOthers);
  await writeJson(FILES.stats, stats);
  await writeJson(FILES.lineage, Object.fromEntries(lineage));
  await writeJson(FILES.state, state);
  await build({ changedDays });

  const share = fresh.length ? ((100 * qwen) / fresh.length).toFixed(1) : '0.0';
  console.log(
    [
      `ingested ${fresh.length} new models, ${qwen} of them Qwen (${share}%)`,
      `window ${oldest} .. ${newest}`,
      `lineage lookups ${baseIds.length}, config probes ${candidates.length}, backfilled ${missing.length}, no evidence ${others.length}, official ${official}`,
      `store holds ${stored.length + qwen + official} releases`,
      `${((Date.now() - started) / 1000).toFixed(1)}s`,
    ].join(' | '),
  );
}

main().catch((err) => {
  console.error(`update failed: ${err.stack || err}`);
  process.exitCode = 1;
});
