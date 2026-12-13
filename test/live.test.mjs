import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveBusy, classifyLive, resetLive } from '../src/live.mjs';

const model = (overrides = {}) => ({
  id: 'org/model',
  createdAt: '2026-12-11T03:42:09.000Z',
  task: 'text-generation',
  tags: [],
  bases: [{ id: 'Qwen/Qwen3-8B', relation: 'finetune' }],
  fingerprint: null,
  ...overrides,
});

const hf = (answers = {}) => ({
  getModel: async () => model(),
  getBases: async () => null,
  getFingerprint: async () => null,
  ...answers,
});

test('a model not in the archive gets a verdict from Hugging Face', async () => {
  resetLive();
  const result = await classifyLive('org/model', { hf: hf(), now: () => '2026-12-11T04:00:00.000Z' });
  assert.equal(result.status, 'ok');
  assert.equal(result.release.tier, 'declared');
  assert.deepEqual(result.release.ev, [{ tier: 'declared', relation: 'finetune', ref: 'Qwen/Qwen3-8B' }]);
  assert.equal(result.release.t, '2026-12-11T03:42:09.000Z');
  assert.equal(result.release.c, '2026-12-11T04:00:00.000Z');
});

test('a model with nothing pointing at Qwen is an answer, not an error', async () => {
  resetLive();
  const result = await classifyLive('org/model', {
    hf: hf({ getModel: async () => model({ id: 'org/plain', bases: [], tags: [] }) }),
  });
  assert.equal(result.status, 'none');
  assert.equal(result.model.id, 'org/plain');
});

test('a missing or gated model is reported as missing', async () => {
  resetLive();
  const result = await classifyLive('org/gone', { hf: hf({ getModel: async () => null }) });
  assert.deepEqual(result, { status: 'missing' });
});

test('an outage is remembered briefly rather than hammered', async () => {
  resetLive();
  let calls = 0;
  const failing = { getModel: async () => { calls += 1; throw new Error('HTTP 503'); }, getBases: async () => null, getFingerprint: async () => null };
  const first = await classifyLive('org/model', { hf: failing });
  assert.equal(first.status, 'error');
  assert.match(first.message, /HTTP 503/);
  const second = await classifyLive('org/model', { hf: failing });
  assert.equal(second.status, 'error');
  assert.equal(calls, 1);
});

test('a verdict is cached, so a crawler cannot make the server re-check it', async () => {
  resetLive();
  let calls = 0;
  const counting = { getModel: async (id) => { calls += 1; return model({ id }); }, getBases: async () => null, getFingerprint: async () => null };
  await classifyLive('org/model', { hf: counting });
  await classifyLive('org/model', { hf: counting });
  assert.equal(calls, 1);
});

test('only a few checks run at once, and the rest are told to come back', async () => {
  resetLive();
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  const slow = { getModel: async (id) => { await gate; return model({ id }); }, getBases: async () => null, getFingerprint: async () => null };
  const turnedAway = [];
  const attempts = Array.from({ length: 20 }, (_, i) =>
    classifyLive(`org/model-${i}`, { hf: slow }).catch((err) => {
      turnedAway.push(err);
      return err;
    }),
  );
  // Let every call reach the queue before the gate opens. The gate opens even
  // when an assertion fails, so a failure cannot leave the test waiting forever.
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(turnedAway.length, 8, `turned away ${turnedAway.length} of ${attempts.length}`);
    assert.ok(turnedAway.every((err) => err instanceof LiveBusy));
  } finally {
    open();
  }
  const done = await Promise.all(attempts);
  assert.equal(done.filter((result) => result.status === 'ok').length, 12);
});
