import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  describeEvidence,
  fingerprintFromConfig,
  fromHuggingFace,
  parseModelId,
  resolveQwenAncestry,
} from '../site/js/classify.js';

const model = (over = {}) => ({ id: 'someone/thing', bases: [], tags: [], fingerprint: null, ...over });

test('a pasted address or id names one model; anything else is a search', () => {
  for (const pasted of [
    'unsloth/Qwen3-8B',
    'https://huggingface.co/unsloth/Qwen3-8B',
    'http://www.huggingface.co/unsloth/Qwen3-8B/',
    'huggingface.co/unsloth/Qwen3-8B',
    'https://huggingface.co/unsloth/Qwen3-8B/tree/main',
    'https://huggingface.co/unsloth/Qwen3-8B/blob/main/config.json',
    'https://huggingface.co/unsloth/Qwen3-8B?library=transformers',
  ]) {
    assert.equal(parseModelId(pasted), 'unsloth/Qwen3-8B', pasted);
  }
  for (const search of ['hermes', '', '   ', 'qwen 3/8b', 'https://example.com/a/b', 'ftp://huggingface.co/a/b', null, undefined, 42]) {
    assert.equal(parseModelId(search), null, String(search));
  }
});

test('fromHuggingFace reads the declared base and relation', () => {
  const m = fromHuggingFace({
    id: 'a/b',
    createdAt: '2026-12-11T00:00:00.000Z',
    pipeline_tag: 'text-generation',
    tags: ['qwen3'],
    baseModels: { relation: 'finetune', models: [{ id: 'Qwen/Qwen3-8B' }] },
    cardData: { base_model: 'Qwen/Qwen3-8B' },
  });
  assert.deepEqual(m.bases, [{ id: 'Qwen/Qwen3-8B', relation: 'finetune' }]);
  assert.equal(m.task, 'text-generation');
  assert.equal(m.url, 'https://huggingface.co/a/b');
});

test('fromHuggingFace falls back to the model card', () => {
  const m = fromHuggingFace({ id: 'a/b', cardData: { base_model: ['x/one', 'x/two'], base_model_relation: 'merge' } });
  assert.deepEqual(m.bases, [
    { id: 'x/one', relation: 'merge' },
    { id: 'x/two', relation: 'merge' },
  ]);
});

test('a base model named by URL is stored as an id', () => {
  const m = fromHuggingFace({ id: 'a/b', cardData: { base_model: 'https://huggingface.co/Qwen/Qwen2.5-0.5B/' } });
  assert.deepEqual(m.bases, [{ id: 'Qwen/Qwen2.5-0.5B', relation: null }]);
  assert.equal(classify(m).tier, 'declared');
  assert.equal(fromHuggingFace({ id: 'a/b', cardData: { base_model: '/workspace/local-model' } }).bases[0].id, '/workspace/local-model');
});

test('a declared Qwen base is the strongest evidence', () => {
  const r = classify(model({ id: 'a/b', bases: [{ id: 'Qwen/Qwen4-35B-A3B', relation: 'finetune' }] }));
  assert.equal(r.verdict, 'yes');
  assert.equal(r.tier, 'declared');
  assert.equal(describeEvidence(r.evidence[0]), 'fine-tune of Qwen/Qwen4-35B-A3B');
});

test('the Qwen org itself is official', () => {
  const r = classify(model({ id: 'Qwen/Qwen3-8B', bases: [{ id: 'Qwen/Qwen3-8B-Base', relation: 'finetune' }] }));
  assert.equal(r.tier, 'official');
  assert.equal(r.evidence.length, 2);
});

test('a base that is itself Qwen counts through lineage', () => {
  const lineage = new Map([['foo/Bar-7B', { qwen: 'Qwen/Qwen3-8B' }]]);
  const r = classify(model({ bases: [{ id: 'foo/Bar-7B', relation: 'finetune' }] }), { lineage });
  assert.equal(r.verdict, 'yes');
  assert.equal(r.tier, 'lineage');
  assert.equal(describeEvidence(r.evidence[0]), 'fine-tune of foo/Bar-7B, itself from Qwen/Qwen3-8B');
});

test('a declared non-Qwen base is taken at its word', () => {
  const r = classify(model({ id: 'a/qwen-distilled', bases: [{ id: 'meta-llama/Llama-2-7b-chat-hf', relation: 'finetune' }] }));
  assert.equal(r.verdict, 'no');
  assert.deepEqual(r.evidence, []);
});

test('a fingerprint can override a wrong declaration', () => {
  const r = classify(
    model({
      bases: [{ id: 'meta-llama/Llama-2-7b-chat-hf', relation: 'finetune' }],
      fingerprint: fingerprintFromConfig({ model_type: 'qwen3', architectures: ['Qwen3ForCausalLM'] }),
    }),
  );
  assert.equal(r.verdict, 'yes');
  assert.equal(r.tier, 'fingerprint');
  assert.equal(describeEvidence(r.evidence[0]), 'architecture is qwen3');
});

test('fingerprints read nested text configs and adapter configs', () => {
  const vl = fingerprintFromConfig({ model_type: 'qwen2_5_vl', text_config: { model_type: 'qwen3' } });
  assert.equal(vl.modelType, 'qwen2_5_vl');
  const adapter = fingerprintFromConfig({ base_model_name_or_path: 'Qwen/Qwen3-4B' }, 'adapter_config.json');
  const r = classify(model({ fingerprint: adapter }));
  assert.equal(r.tier, 'declared');
  assert.equal(describeEvidence(r.evidence[0]), 'adapter on Qwen/Qwen3-4B');
});

test('name and tags are the weakest tier, and only without a declared base', () => {
  assert.equal(classify(model({ id: 'a/qwen3-8b-thing' })).tier, 'name');
  assert.equal(classify(model({ id: 'a/thing', tags: ['qwen2'] })).tier, 'name');
  assert.equal(classify(model({ id: 'a/thing' })).verdict, 'no');
});

test('resolveQwenAncestry follows the chain, caches lookups and survives cycles', async () => {
  const tree = {
    'foo/Bar-7B': ['baz/Mid-7B'],
    'baz/Mid-7B': ['qux/Old-7B'],
    'qux/Old-7B': ['Qwen/Qwen3-8B'],
    'loop/a': ['loop/b'],
    'loop/b': ['loop/a'],
    'gone/model': null,
  };
  const calls = [];
  const lookup = async (id) => {
    calls.push(id);
    return id in tree ? tree[id] : null;
  };
  const cache = new Map();
  const deep = await resolveQwenAncestry(['foo/Bar-7B'], lookup, { cache, maxDepth: 3 });
  assert.equal(deep.get('foo/Bar-7B').qwen, 'Qwen/Qwen3-8B');

  const shallow = await resolveQwenAncestry(['foo/Bar-7B'], lookup, { cache, maxDepth: 2 });
  assert.equal(shallow.get('foo/Bar-7B').qwen, null, 'depth limit is respected');
  assert.deepEqual(calls, ['foo/Bar-7B', 'baz/Mid-7B', 'qux/Old-7B'], 'second run came from the cache');

  const loops = await resolveQwenAncestry(['loop/a', 'gone/model'], lookup, { cache });
  assert.equal(loops.get('loop/a').qwen, null);
  assert.equal(loops.get('gone/model').qwen, null);
});
