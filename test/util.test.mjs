import test from 'node:test';
import assert from 'node:assert/strict';
import { baseSlug, looksLikeSecret } from '../src/util.mjs';

test('an id that carries something shaped like a token is refused', () => {
  // Built, not written out: a literal token in this file would itself be a leak.
  const token = `hf_${'a'.repeat(30)}`;
  assert.equal(looksLikeSecret(`mista77lee/${token}`), true);
  assert.equal(looksLikeSecret(token), true);
  for (const id of ['Qwen/Qwen3-8B', 'unsloth/Qwen3-8B-GGUF', 'org/hf_short', 'org/model-hf', '', null, undefined]) {
    assert.equal(looksLikeSecret(id), false, String(id));
  }
});

test('a base model keeps its own slug', () => {
  assert.equal(baseSlug('Qwen/Qwen3-8B'), 'qwen3-8b');
  assert.equal(baseSlug('unsloth/Qwen3-8B'), 'unsloth-qwen3-8b');
});
