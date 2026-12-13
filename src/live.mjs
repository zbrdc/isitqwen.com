// A verdict for a model that is not in the archive yet, reached on demand.
//
// The ingest stores only what it has seen, hourly, and cannot page back in time.
// This is how any other public model gets an answer when its page is opened:
// the same classifier, run against Hugging Face, with the result cached.
import { classify, fingerprintFacts, isQwenId, resolveQwenAncestry } from '../site/js/classify.js';
import { getBases, getFingerprint, getModel } from './hf.mjs';
import { publicEvidence } from './stats.mjs';

const TTL_MS = 3600e3; // a verdict holds for an hour
const FAILURE_TTL_MS = 60e3; // an outage is remembered briefly, not hammered
const CACHE_LIMIT = 2000;
const MAX_ACTIVE = 4; // checks in flight at once
const MAX_WAITING = 8; // requests prepared to wait for one
const HF_OPTIONS = { timeoutMs: 8000, retries: 1 };

/** The server is already checking as many models as it will at once. */
export class LiveBusy extends Error {
  constructor() {
    super('too many live checks');
    this.name = 'LiveBusy';
  }
}

const cache = new Map(); // id -> { at, ttl, value }
let active = 0;
const waiting = [];

function acquire() {
  if (active < MAX_ACTIVE) {
    active += 1;
    return Promise.resolve();
  }
  if (waiting.length >= MAX_WAITING) return Promise.reject(new LiveBusy());
  return new Promise((resolve) => waiting.push(resolve));
}

function releaseSlot() {
  const next = waiting.shift();
  // A waiter takes over the slot, so the count does not change.
  if (next) next();
  else active -= 1;
}

function remember(id, value, ttl) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(id, { at: Date.now(), ttl, value });
  return value;
}

/** Forget every cached verdict. For tests, and for a change of Hugging Face. */
export function resetLive() {
  cache.clear();
  active = 0;
  waiting.length = 0;
}

/**
 * Classify one public model now.
 *
 * `hf` is injectable so the tests can answer for Hugging Face. The result is one
 * of: { status: 'ok', release }, { status: 'none', model }, { status: 'missing' }
 * or { status: 'error', message }. Nothing here throws except `LiveBusy`.
 */
export async function classifyLive(id, { hf = { getModel, getBases, getFingerprint }, now = () => new Date().toISOString() } = {}) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;

  await acquire();
  try {
    const model = await hf.getModel(id, HF_OPTIONS);
    if (!model) return remember(id, { status: 'missing' }, TTL_MS);

    const baseIds = [...new Set(model.bases.map((base) => base.id))].filter((base) => !isQwenId(base));
    const lineage = await resolveQwenAncestry(baseIds, (base) => hf.getBases(base, HF_OPTIONS), { maxDepth: 2 });
    const fingerprint = await hf.getFingerprint(id, HF_OPTIONS);
    model.fingerprint = fingerprint;

    const result = classify(model, { lineage });
    const checkedAt = now();
    if (result.verdict !== 'yes') return remember(id, { status: 'none', model, checkedAt }, TTL_MS);

    return remember(
      id,
      {
        status: 'ok',
        checkedAt,
        release: {
          id: model.id,
          t: model.createdAt || checkedAt,
          c: checkedAt,
          task: model.task || null,
          tier: result.tier,
          ev: publicEvidence(result.evidence),
          fp: fingerprintFacts(fingerprint),
          // A fingerprint that overrode a declared base: the page shows both.
          ...(result.tier === 'fingerprint' && model.bases.length > 0 ? { b: model.bases.map((base) => base.id) } : {}),
        },
      },
      TTL_MS,
    );
  } catch (err) {
    return remember(id, { status: 'error', message: err.message }, FAILURE_TTL_MS);
  } finally {
    releaseSlot();
  }
}
