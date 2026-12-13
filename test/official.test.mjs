import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { newOfficialReleases } from '../src/official.mjs';

const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});

const list = [
  {
    id: 'Qwen/Qwen3-8B',
    createdAt: '2025-04-28T00:00:00.000Z',
    pipeline_tag: 'text-generation',
    tags: [],
    cardData: {},
    baseModels: { models: [{ id: 'Qwen/Qwen3-8B-Base' }], relation: 'finetune' },
  },
  { id: 'Qwen/Qwen3-8B-Base', createdAt: '2025-04-28T00:00:00.000Z', pipeline_tag: 'text-generation', tags: [], cardData: {} },
];

beforeEach(() => {
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes('/api/models?')) return new Response(JSON.stringify(list), { status: 200 });
    if (target.endsWith('/raw/main/config.json')) {
      return new Response(JSON.stringify({ model_type: 'qwen3', architectures: ['Qwen3ForCausalLM'] }), { status: 200 });
    }
    return new Response('', { status: 404 });
  };
});

test('the Qwen organisation’s models are classified as official, with their config facts', async () => {
  const rows = await newOfficialReleases({ storedIds: new Set() });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.id), ['Qwen/Qwen3-8B', 'Qwen/Qwen3-8B-Base']);
  for (const row of rows) {
    assert.equal(row.tier, 'official');
    assert.equal(row.ev[0].tier, 'official');
    assert.equal(row.fp.modelType, 'qwen3');
  }
  // Only models missing from the archive come back, so it can run every hour.
  const again = await newOfficialReleases({ storedIds: new Set(rows.map((row) => row.id)) });
  assert.deepEqual(again, []);
});

test('a config that cannot be read does not lose the release', async () => {
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes('/api/models?')) return new Response(JSON.stringify(list), { status: 200 });
    return new Response('', { status: 401 });
  };
  const rows = await newOfficialReleases({ storedIds: new Set() });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].fp, null);
  assert.equal(rows[0].tier, 'official');
});
