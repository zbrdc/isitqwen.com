import test from 'node:test';
import assert from 'node:assert/strict';
import { cardPng } from '../src/ogimage.mjs';

const header = (png) => ({ signature: png.subarray(0, 8).toString('hex'), width: png.readUInt32BE(16), height: png.readUInt32BE(20), depth: png[24], colour: png[25] });

test('a card is a 1200x630 RGBA PNG', () => {
  const png = cardPng({ id: 'Qwen/Qwen3-8B', verdict: 'yes', detail: 'published by the Qwen org' });
  assert.deepEqual(header(png), { signature: '89504e470d0a1a0a', width: 1200, height: 630, depth: 8, colour: 6 });
});

test('the answer follows the verdict, and no two verdicts draw the same card', () => {
  const yes = cardPng({ id: 'org/model', verdict: 'yes', detail: 'fine-tune of Qwen/Qwen3-8B' });
  const name = cardPng({ id: 'org/model', verdict: 'name', detail: 'the name says Qwen' });
  const none = cardPng({ id: 'org/model', verdict: 'none', detail: 'declares no base model' });
  assert.notDeepEqual(yes, name);
  assert.notDeepEqual(name, none);
});

test('a card never answers "yes" without a verdict to back it', () => {
  const yes = cardPng({ id: 'org/model', verdict: 'yes', detail: '' });
  const missing = cardPng({ id: 'org/model', verdict: 'missing', detail: 'no public model at this address' });
  const unknown = cardPng({ id: 'org/model', verdict: 'unknown', detail: 'could not be checked just now' });
  const unasked = cardPng({ id: 'org/model', detail: '' });
  assert.notDeepEqual(yes, missing);
  assert.notDeepEqual(yes, unknown);
  assert.notDeepEqual(missing, unknown);
  assert.deepEqual(unasked, cardPng({ id: 'org/model', verdict: 'unknown', detail: '' }), 'no verdict draws an unknown card');
});

test('an awkward id still gets a card', () => {
  for (const id of ['org/', 'a', `org/${'x'.repeat(300)}`, 'org/日本語', 'org/a.b_c-d']) {
    const png = cardPng({ id, verdict: 'yes', detail: '' });
    assert.equal(header(png).width, 1200, id);
    assert.equal(header(png).height, 630, id);
  }
});
