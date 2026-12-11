import test from 'node:test';
import assert from 'node:assert/strict';
import { modelPage, notQwenPage, qwendexIndexPage, qwendexIssuePage } from '../src/render.mjs';
import { ISSUES } from '../src/qwendex.mjs';

const summary = {
  month: '2026-12',
  first: '2026-12-10',
  last: '2026-12-11',
  checked: 1000,
  qwen: 300,
  share: 30,
  releases: 300,
  tiers: { declared: 200, lineage: 10, fingerprint: 30, name: 60 },
  relations: { adapter: 1, finetune: 2, quantized: 3, merge: 4 },
  bases: [{ id: 'Qwen/Qwen3-8B', count: 20 }],
  baseCount: 5,
  withBase: 210,
  orgs: [{ id: 'someone', count: 4 }],
  publisherCount: 50,
  oneOff: 30,
  days: [
    { date: '2026-12-10', models: 588, qwen: 149 },
    { date: '2026-12-11', models: 412, qwen: 151 },
  ],
};

test('an issue fills in its figures and leaves no placeholder behind', () => {
  const html = qwendexIssuePage({ issue: ISSUES[0], summary, updatedAt: '2026-12-11T04:00:00.000Z' });
  assert.match(html, /1,000 models were uploaded to Hugging Face/);
  assert.match(html, /300 of them, 30\.0%, carry evidence/);
  assert.doesNotMatch(html, /\{\w+\}/);
  assert.match(html, /<link rel="canonical" href="https:\/\/isitqwen\.com\/qwendex\/2026-12\/">/);
  assert.match(html, /"@type":"Article"/);
});

test('an issue escapes ids that come from Hugging Face', () => {
  const html = qwendexIssuePage({ issue: ISSUES[0], summary: { ...summary, bases: [{ id: '<img src=x onerror=alert(1)>', count: 20 }] } });
  assert.ok(!html.includes('<img src=x'));
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('the Qwendex index links to every issue', () => {
  const html = qwendexIndexPage({ issues: ISSUES, months: { months: [{ month: '2026-12', models: 1000, qwen: 300 }] } });
  assert.match(html, /href="\/qwendex\/2026-12\/"/);
  assert.match(html, /30\.0% of 1,000 uploads/);
});

test('the not-Qwen page keeps the honest wording and escapes ids', () => {
  const html = notQwenPage({
    stats: { trackingSince: '2026-12-10T19:43:53.000Z', total: { models: 1000, qwen: 300 } },
    others: { releases: [{ id: 'x/<script>alert(1)</script>', t: '2026-12-11T01:00:00.000Z', b: ['<b>base</b>'] }] },
    ledger: { since: '2026-12-11', declared: 400, none: 300, bases: [{ id: '<i>x</i>', count: 3 }] },
  });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<b>base</b>'));
  assert.match(html, /700 of them, 70\.0%, showed no evidence/);
  assert.match(html, /That is not proof that they are not/);
});

test('a model page is titled after what the evidence says it is', () => {
  const page = (relation, tier = 'declared') =>
    modelPage(
      {
        id: 'org/model',
        t: '2026-12-11T01:00:00.000Z',
        c: '2026-12-11T02:00:00.000Z',
        tier,
        ev: [{ tier, relation, ref: 'Qwen/Qwen3-8B' }],
        fp: { file: 'config.json', modelType: 'qwen3', architectures: ['Qwen3ForCausalLM'], vocabSize: 151936 },
      },
      [],
    );
  assert.match(page('quantized'), /<title>Is model a Qwen quantisation\? Yes\./);
  assert.match(page('adapter'), /<h1>Is model a Qwen adapter\?<\/h1>/);
  assert.match(page('finetune', 'fingerprint'), /<title>Is model a Qwen model\? Yes\./);
});

test('a name-only match gets a page that says so, without a badge, and is not indexed', () => {
  const html = modelPage(
    {
      id: 'themes12/Pappim-Qwen3.8-27B',
      t: '2026-12-11T04:06:51.000Z',
      c: '2026-12-11T04:07:32.227Z',
      tier: 'name',
      ev: [{ tier: 'name', text: 'the name says Qwen' }],
      fp: null,
    },
    [],
  );
  assert.match(html, /<title>Is Pappim-Qwen3\.8-27B a Qwen model\? Name only\./);
  assert.match(html, /<meta name="robots" content="noindex, follow">/);
  assert.match(html, /listed only because its name or a tag mentions Qwen/);
  assert.match(html, /<th scope="row">Name or tag<\/th>/);
  assert.match(html, /There is no badge for a name-only match/);
  assert.doesNotMatch(html, /verdict-text">Yes\./);
});

test('a fingerprint that overrode a declared base shows both', () => {
  const html = modelPage(
    {
      id: 'org/model',
      t: '2026-12-11T01:00:00.000Z',
      c: '2026-12-11T02:00:00.000Z',
      tier: 'fingerprint',
      ev: [{ tier: 'fingerprint', text: 'architecture is Qwen3ForCausalLM', ref: 'Qwen3ForCausalLM' }],
      fp: { file: 'config.json', modelType: 'qwen3', architectures: ['Qwen3ForCausalLM'], vocabSize: 151936 },
      b: ['meta-llama/Llama-3.1-8B'],
    },
    [],
  );
  assert.match(html, /declares meta-llama\/Llama-3\.1-8B as its base model, but its config\.json names a Qwen architecture/);
  assert.match(html, /<th scope="row">Declared base<\/th>/);
});
