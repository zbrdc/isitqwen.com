import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDay, recordModel } from '../src/stats.mjs';

const model = (id, bases = []) => ({
  id,
  bases: bases.map((base) => ({ id: base, relation: 'finetune' })),
  task: null,
});
const no = { verdict: 'no', tier: null, evidence: [] };
const yes = {
  verdict: 'yes',
  tier: 'declared',
  evidence: [{ tier: 'declared', relation: 'finetune', ref: 'Qwen/Qwen3-8B' }],
};

test('an upload with no Qwen evidence is counted with the base it declares', () => {
  const day = emptyDay();
  recordModel(day, model('a/llama-tune', ['meta-llama/Llama-3.1-8B']), no);
  assert.deepEqual(day, {
    ...emptyDay(),
    models: 1,
    otherBases: { 'meta-llama/Llama-3.1-8B': 1 },
    otherDeclared: 1,
  });
});

test('an upload that declares nothing is counted as such', () => {
  const day = emptyDay();
  recordModel(day, model('a/mystery'), no);
  assert.equal(day.otherNone, 1);
  assert.equal(day.otherDeclared, 0);
  assert.deepEqual(day.otherBases, {});
});

test('a base declared twice by one upload counts once', () => {
  const day = emptyDay();
  recordModel(day, model('a/merge', ['x/one', 'x/one', 'x/two']), no);
  assert.deepEqual(day.otherBases, { 'x/one': 1, 'x/two': 1 });
});

test('a Qwen release stays out of the other side of the ledger', () => {
  const day = emptyDay();
  recordModel(day, model('a/qwen-tune', ['Qwen/Qwen3-8B']), yes);
  assert.equal(day.qwen, 1);
  assert.deepEqual(day.otherBases, {});
  assert.equal(day.otherDeclared, 0);
  assert.equal(day.otherNone, 0);
  assert.deepEqual(day.bases, { 'Qwen/Qwen3-8B': 1 });
});

test('a day stored before the ledger was kept is filled in on the next run', () => {
  const day = { models: 0, qwen: 0, tiers: {}, relations: {}, bases: {}, orgs: {}, tasks: {} };
  recordModel(day, model('a/llama-tune', ['meta-llama/Llama-3.1-8B']), no);
  assert.equal(day.otherDeclared, 1);
  assert.deepEqual(day.otherBases, { 'meta-llama/Llama-3.1-8B': 1 });
});
