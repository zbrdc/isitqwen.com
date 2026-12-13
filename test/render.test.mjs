import test from 'node:test';
import assert from 'node:assert/strict';
import { archivePage, modelPage, notQwenPage, qwendexIndexPage, qwendexIssuePage } from '../src/render.mjs';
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
  otherBases: [
    { id: 'meta-llama/Llama-3.1-8B-Instruct', count: 40 },
    { id: 'mistralai/Mistral-7B-v0.3', count: 25 },
  ],
  otherBaseCount: 12,
  otherWithBase: 500,
  days: [
    { date: '2026-12-10', models: 588, qwen: 149 },
    { date: '2026-12-11', models: 412, qwen: 151 },
  ],
};

test('an issue fills in its figures and leaves no placeholder behind', () => {
  const html = qwendexIssuePage({ issue: ISSUES[0], summary, updatedAt: '2026-12-11T04:00:00.000Z' });
  assert.match(html, /1,000 uploads appeared on Hugging Face/);
  assert.match(html, /300 of them, 30\.0%, carry evidence/);
  // schema.org's own {search_term_string} template is not a figure to fill.
  assert.doesNotMatch(html, /\{(?!search_term_string\})\w+\}/);
  assert.match(html, /<link rel="canonical" href="https:\/\/isitqwen\.com\/qwendex\/2026-12\/">/);
  assert.match(html, /"@type":"Article"/);
  assert.match(html, /<h2>What the rest of Hugging Face is built on<\/h2>/);
  assert.match(html, /500 of them declare one that is not Qwen, and between them they name 12 different ones/);
  // Every issue, not just the first, must have a figure for every placeholder.
  for (const issue of ISSUES) {
    assert.doesNotMatch(qwendexIssuePage({ issue, summary, updatedAt: '2026-12-11T04:00:00.000Z' }), /\{(?!search_term_string\})\w+\}/);
  }
});

test('the archive offers a second view: what the rest of Hugging Face is built on', () => {
  const rest = archivePage({
    view: 'rest',
    rest: {
      since: '2026-12-10',
      declared: 412,
      none: 300,
      bases: [
        { id: 'meta-llama/Llama-3.1-8B-Instruct', count: 40 },
        { id: '<img src=x onerror=alert(1)>', count: 3 },
      ],
    },
  });
  assert.match(rest, /<h1>What the rest of Hugging Face is built on<\/h1>/);
  assert.match(rest, /2 base models, named by 412 uploads with no Qwen evidence since December 10, 2026/);
  assert.match(rest, /<link rel="canonical" href="https:\/\/isitqwen\.com\/models\/\?view=rest">/);
  assert.ok(!rest.includes('<img src=x'));
  assert.match(rest, /href="\/models\/\?view=rest" aria-current="page"/);
  assert.match(rest, /href="\/models\/">Qwen releases<\/a>/);

  const releases = [
    {
      id: 'org/model',
      t: '2026-12-11T01:00:00.000Z',
      c: '2026-12-11T02:00:00.000Z',
      task: null,
      tier: 'declared',
      ev: [{ tier: 'declared', relation: 'finetune', ref: 'Qwen/Qwen3-4B' }],
      fp: null,
    },
  ];
  const list = archivePage({
    result: { releases, total: 1, windowed: false },
    page: 1,
    perPage: 50,
    params: { q: '', base: '', org: '', tier: '', task: '' },
    trackingSince: null,
  });
  assert.match(list, /href="\/models\/" aria-current="page">Qwen releases<\/a>/);
  assert.match(list, /href="\/models\/\?view=rest">What the rest of Hugging Face is built on<\/a>/);
  assert.doesNotMatch(list, /What the rest of Hugging Face is built on<\/h1>/);
});

test('the not-Qwen page points to the full table of base models', () => {
  const html = notQwenPage({
    stats: { total: { models: 1000, qwen: 300 } },
    ledger: {
      since: '2026-12-10',
      declared: 400,
      none: 300,
      bases: Array.from({ length: 30 }, (_, i) => ({ id: `org/base-${i}`, count: 30 - i })),
    },
    releases: [],
    total: 700,
  });
  assert.match(html, /<h2>What the rest of Hugging Face is built on<\/h2>/);
  assert.match(html, /See all 30 base models/);
  assert.doesNotMatch(html, /org\/base-29/);
});

test('an issue escapes ids that come from Hugging Face', () => {
  const html = qwendexIssuePage({ issue: ISSUES[0], summary: { ...summary, bases: [{ id: '<img src=x onerror=alert(1)>', count: 20 }] } });
  assert.ok(!html.includes('<img src=x'));
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  const other = qwendexIssuePage({ issue: ISSUES[0], summary: { ...summary, otherBases: [{ id: '<svg onload=alert(1)>', count: 5 }] } });
  assert.ok(!other.includes('<svg onload'));
});

test('the Qwendex index links to every issue', () => {
  const html = qwendexIndexPage({ issues: ISSUES, months: { months: [{ month: '2026-12', models: 1000, qwen: 300 }] } });
  assert.match(html, /href="\/qwendex\/2026-12\/"/);
  assert.match(html, /30\.0% of 1,000 uploads/);
});

test('the not-Qwen page keeps the honest wording and escapes ids', () => {
  const html = notQwenPage({
    stats: { trackingSince: '2026-12-10T19:43:53.000Z', total: { models: 1000, qwen: 300 } },
    releases: [{ id: 'x/<script>alert(1)</script>', t: '2026-12-11T01:00:00.000Z', b: ['<b>base</b>'] }],
    total: 698,
    ledger: { since: '2026-12-11', declared: 400, none: 300, bases: [{ id: '<i>x</i>', count: 3 }] },
  });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<b>base</b>'));
  assert.match(html, /700 of them, 70\.0%, showed no evidence/);
  assert.match(html, /That is not proof that they are not/);
  assert.match(html, /2 of those uploads are no longer listed by Hugging Face, so they are not in the ledger/);
  assert.doesNotMatch(notQwenPage({ stats: { total: { models: 1000, qwen: 300 } }, ledger: null, releases: [], total: 700 }), /no longer listed/);
  assert.match(notQwenPage({ stats: { total: { models: 3, qwen: 1 } }, ledger: null, releases: [], total: 1 }), /One of those uploads is no longer listed by Hugging Face, so it is not in the ledger/);
});

test('the not-Qwen list pages through the ledger and keeps searches out of the index', () => {
  const releases = [2, 3].map((i) => ({ id: `org/model-${i}`, t: '2026-12-11T01:00:00.000Z' }));
  const searched = notQwenPage({ stats: { total: { models: 10, qwen: 3 } }, ledger: null, releases, total: 5, page: 2, pages: 3, q: 'model' });
  assert.doesNotMatch(searched, /no longer listed/);
  assert.match(searched, /href="\/not-qwen\/\?q=model">Newer<\/a>/);
  assert.match(searched, /href="\/not-qwen\/\?q=model&amp;page=3"/);
  assert.match(searched, /<meta name="robots" content="noindex, follow">/);
  assert.match(searched, /org\/model-2/);
  assert.doesNotMatch(searched, /What &ldquo;no evidence&rdquo; means here/);

  const first = notQwenPage({ stats: { total: { models: 10, qwen: 3 } }, ledger: null, releases, total: 7, page: 1, pages: 3 });
  assert.doesNotMatch(first, /no longer listed/);
  assert.match(first, /<h2>What &ldquo;no evidence&rdquo; means here<\/h2>/);
  assert.match(first, /<link rel="canonical" href="https:\/\/isitqwen\.com\/not-qwen\/">/);
  assert.match(first, /href="\/not-qwen\/\?page=2"/);
  assert.doesNotMatch(first, /noindex/);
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

test('a model page keeps its structured data valid when an id contains a <', () => {
  const id = 'org/<script>alert(1)</script>';
  const html = modelPage(
    { id, t: '2026-12-11T01:00:00.000Z', c: '2026-12-11T02:00:00.000Z', tier: 'declared', ev: [{ tier: 'declared', relation: 'finetune', ref: 'Qwen/Qwen3-8B' }], fp: null },
    [],
  );
  // The id is text on the page, and cannot end the script block it sits in.
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  assert.doesNotMatch(block, /</);
  const data = JSON.parse(block);
  assert.equal(data['@graph'][1].itemListElement[2].name, id);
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

test('the archive pager never links past the last page', () => {
  const releases = Array.from({ length: 50 }, (_, i) => ({
    id: `org/model-${i}`,
    t: '2026-12-11T01:00:00.000Z',
    c: '2026-12-11T02:00:00.000Z',
    task: null,
    tier: 'declared',
    ev: [{ tier: 'declared', relation: 'finetune', ref: 'Qwen/Qwen3-4B' }],
    fp: null,
  }));
  const blank = { q: '', base: '', org: '', tier: '', task: '' };
  const page = (pageNo, total, windowed, params = blank) =>
    archivePage({ result: { releases, total, windowed }, page: pageNo, perPage: 50, params, trackingSince: null });

  const first = page(1, 120, false);
  assert.match(first, /href="\/models\/\?page=2">Older<\/a>/);
  assert.doesNotMatch(first, /Newer/);
  const middle = page(2, 120, false);
  assert.match(middle, /Newer/);
  assert.match(middle, /Older/);
  // A full last page used to offer an "Older" link to an empty page.
  assert.doesNotMatch(page(1, 50, false), /Older/);
  assert.doesNotMatch(page(1, 50, true, { ...blank, base: 'Qwen/Qwen3-4B' }), /Older/);
  assert.match(page(1, 120, true, { ...blank, base: 'Qwen/Qwen3-4B' }), /Older/);
  assert.doesNotMatch(page(3, 120, false), /Older/);
  assert.match(page(3, 120, false), /Newer/);
});
