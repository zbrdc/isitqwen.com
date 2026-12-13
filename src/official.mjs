#!/usr/bin/env node
// The Qwen organisation's own releases. The hourly feed watches new uploads, so
// without this the models Qwen published before tracking began would be missing
// for ever, and they are the releases everything else on the site descends from.
//
// It is safe to run as often as you like: only ids missing from the archive are
// read again. Those releases are archived but never counted in the Qwendex, which
// measures the stream of uploads, not the publisher's back catalogue.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, fingerprintFacts } from '../site/js/classify.js';
import { build, FILES } from './build.mjs';
import { getFingerprint, listByAuthor } from './hf.mjs';
import { publicEvidence } from './stats.mjs';
import { appendJsonl, readJsonl } from './store.mjs';
import { mapLimit } from './util.mjs';

const ORG = 'Qwen';
const LIMIT = Number(process.env.OFFICIAL_LIMIT) || 1000;
const FACT_CONCURRENCY = 8;

/**
 * The Qwen organisation's models that are not in `storedIds`, classified and
 * (unless `fetchFacts` is false) with the facts from their config file.
 */
export async function newOfficialReleases({ storedIds, fetchFacts = true } = {}) {
  const models = await listByAuthor(ORG, LIMIT);
  const fresh = models.filter((model) => !storedIds.has(model.id));
  if (fresh.length === 0) return [];
  if (fetchFacts) {
    await mapLimit(fresh, FACT_CONCURRENCY, async (model) => {
      model.fingerprint = await getFingerprint(model.id);
    });
  }
  const checkedAt = new Date().toISOString();
  return fresh.map((model) => {
    const result = classify(model);
    return {
      id: model.id,
      t: model.createdAt,
      c: checkedAt,
      task: model.task || null,
      tier: result.tier,
      ev: publicEvidence(result.evidence),
      ...(fetchFacts ? { fp: fingerprintFacts(model.fingerprint) } : {}),
    };
  });
}

async function main() {
  const started = Date.now();
  const stored = await readJsonl(FILES.releases);
  const storedIds = new Set(stored.map((r) => r.id));
  const records = await newOfficialReleases({ storedIds });
  await appendJsonl(FILES.releases, records);
  await build();
  console.log(
    [
      `official releases: ${records.length} new, ${stored.length} already archived`,
      `store holds ${stored.length + records.length} releases`,
      `${((Date.now() - started) / 1000).toFixed(1)}s`,
    ].join(' | '),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`official releases failed: ${err.stack || err}`);
    process.exitCode = 1;
  });
}
