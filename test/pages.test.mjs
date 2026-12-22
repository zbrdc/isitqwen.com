import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aboutPage,
  archivePage,
  dayPage,
  homePage,
  methodologyPage,
  modelPage,
  noEvidencePage,
  notFoundPage,
  officialPage,
  releasesIndexPage,
} from '../src/render.mjs';
import { llmsFullText, llmsText } from '../src/llms.mjs';

const release = (id, tier = 'declared', extra = {}) => ({
  id,
  t: '2026-12-11T03:42:09.000Z',
  c: '2026-12-11T03:47:50.000Z',
  task: 'text-generation',
  tier,
  ev: [{ tier, relation: 'finetune', ref: 'Qwen/Qwen3-8B' }],
  fp: null,
  ...extra,
});

const stats = {
  generatedAt: '2026-12-11T03:47:50.000Z',
  trackingSince: '2026-12-10T19:43:53.000Z',
  total: { models: 1107, qwen: 308 },
  today: { date: '2026-12-11', models: 519, qwen: 159 },
  last24h: { models: 1107, qwen: 308 },
  week: {
    models: 1107,
    qwen: 308,
    tiers: [['declared', 220], ['fingerprint', 35]],
    relations: [['adapter', 81]],
    topBases: [['Qwen/Qwen4-35B-A3B', 34]],
    topOrgs: [['mradermacher', 13]],
    tasks: [['text-generation', 200]],
  },
  days: [
    { date: '2026-12-10', models: 588, qwen: 149 },
    { date: '2026-12-11', models: 519, qwen: 159 },
  ],
};

test('the home page carries the answer, the releases and the numbers in its HTML', () => {
  const html = homePage({ latest: { releases: [release('org/model'), release('org/other')], total: 308 }, stats });
  assert.match(html, /<title>Is It Qwen\? Yes\. Every new Qwen release, checked\.<\/title>/);
  assert.match(html, /<meta name="description" content="Every new model release on Hugging Face, checked for Qwen\./);
  assert.match(html, /<h1>Is it Qwen\?<\/h1>/);
  // The Qwendex figure is in the HTML, not drawn later by a script.
  assert.match(html, /<p class="index-figure" id="index-share">31%<\/p>/);
  assert.match(html, /159 of 519 new models on Hugging Face today were Qwen\./);
  assert.match(html, /Since Dec 10: 308 of 1,107 \(27\.8%\)/);
  assert.match(html, /Latest<\/span><a href="\/model\/org\/model">org\/model<\/a>/);
  assert.match(html, /<a class="id" href="\/model\/org\/other">org\/other<\/a>/);
  assert.match(html, /fine-tune of <a href="\/base-model\/qwen\/qwen3-8b\/">Qwen\/Qwen3-8B<\/a>/);
  assert.match(html, /Last seven days: 308 of 1,107 new models were Qwen \(27\.8%\)\./);
  assert.match(html, /mradermacher/);
  // Nothing a crawler reads is a placeholder.
  assert.doesNotMatch(html, /Loading|&ndash;<\/p>/);
  assert.match(html, /"@type":"CollectionPage"/);
  assert.match(html, /"itemListElement":\[\{"@type":"ListItem","position":1,"url":"https:\/\/isitqwen\.com\/model\/org\/model"/);
  assert.match(html, /"@type":"WebSite","@id":"https:\/\/isitqwen\.com\/#website"/);
  assert.match(html, /"@type":"Organization","@id":"https:\/\/isitqwen\.com\/#organization"/);
  assert.match(html, /rel="alternate" type="application\/feed\+json"/);
});

test('the home page serves the other view too, without making it a second copy of the archive', () => {
  const html = homePage({
    latest: { releases: [release('org/model')], total: 308 },
    stats,
    view: 'rest',
    rest: { since: '2026-12-10', declared: 412, bases: [{ id: 'meta-llama/Llama-3.1-8B-Instruct', count: 40 }] },
  });
  assert.match(html, /<h2 id="feed-title">What the rest of Hugging Face is built on<\/h2>/);
  assert.match(html, /1 base models, named by 412 uploads with no Qwen evidence since December 10, 2026/);
  assert.match(html, /<ol class="feed" id="feed-list" hidden>/);
  assert.match(html, /<div id="rest">/);
  assert.match(html, /<meta name="robots" content="noindex, follow">/);
});

test('a day page lists that day and links to its neighbours', () => {
  const html = dayPage({
    date: '2026-12-11',
    releases: [release('org/model'), release('org/other')],
    total: 159,
    page: 1,
    pages: 2,
    prev: '2026-12-10',
    next: null,
    statsDay: { date: '2026-12-11', models: 519, qwen: 159 },
  });
  assert.match(html, /<h1>Qwen releases on December 11, 2026<\/h1>/);
  assert.match(html, /159 releases labelled Qwen, 30\.6% of the 519 uploads checked that day\./);
  assert.match(html, /<link rel="canonical" href="https:\/\/isitqwen\.com\/releases\/2026-12-11\/">/);
  assert.match(html, /Older day: December 10, 2026/);
  assert.doesNotMatch(html, /Newer day/);
  assert.match(html, /href="\/releases\/2026-12-11\/\?page=2">Older<\/a>/);
  assert.match(html, /"@type":"CollectionPage","name":"Qwen releases on December 11, 2026"/);
  // The id from Hugging Face cannot break out of the structured data.
  const blocked = dayPage({ date: '2026-12-11', releases: [release('org/<script>alert(1)</script>')], total: 1 });
  const block = blocked.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  assert.doesNotMatch(block, /</);
});

test('the day index groups the archive by month', () => {
  const html = releasesIndexPage({
    days: [
      { date: '2026-12-11', count: 159 },
      { date: '2026-12-10', count: 149 },
    ],
    stats,
    trackingSince: '2026-12-10T19:43:53.000Z',
  });
  assert.match(html, /<h1>Qwen releases by day<\/h1>/);
  assert.match(html, /<h2>December 2026<\/h2>/);
  assert.match(html, /href="\/releases\/2026-12-11\/"><time datetime="2026-12-11">December 11, 2026<\/time><\/a>/);
  assert.match(html, /30\.6%/);
  assert.match(html, /<link rel="canonical" href="https:\/\/isitqwen\.com\/releases\/">/);
});

test('the archive is headed with the words people search for, and links to every day', () => {
  const html = archivePage({
    result: { releases: [release('org/model')], total: 308, windowed: false },
    page: 1,
    perPage: 50,
    params: { q: '', base: '', org: '', tier: '', task: '' },
    trackingSince: '2026-12-10T19:43:53.000Z',
    days: [
      { date: '2026-12-11', count: 159 },
      { date: '2026-12-10', count: 149 },
    ],
  });
  assert.match(html, /<h1>Qwen releases<\/h1>/);
  assert.match(html, /<h2>By day<\/h2>/);
  assert.match(html, /href="\/releases\/2026-12-11\/">December 11, 2026<\/a>/);
  assert.match(html, /"@type":"CollectionPage","name":"Qwen releases"/);
});

test('the method page answers the questions people ask, with the current figures', () => {
  const html = methodologyPage({ stats });
  assert.match(html, /<title>How to tell if a model is Qwen \| Is It Qwen\?<\/title>/);
  assert.match(html, /<h1>How to tell if a model is Qwen<\/h1>/);
  assert.match(html, /27\.8% of the 1,107 uploads checked since December 10, 2026/);
  assert.match(html, /"@type":"FAQPage"/);
  const block = html.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema\.org","@type":"FAQPage"[\s\S]*?)<\/script>/)[1];
  const data = JSON.parse(block);
  assert.equal(data.mainEntity.length, 7);
  assert.ok(data.mainEntity.every((item) => item.acceptedAnswer.text.length > 20));
  assert.doesNotMatch(data.mainEntity[0].acceptedAnswer.text, /<code>/);
});

test('a model with no evidence gets an honest page that is not indexed', () => {
  const html = noEvidencePage({
    id: 'meta-llama/Llama-3.1-8B-Instruct',
    model: { id: 'meta-llama/Llama-3.1-8B-Instruct', createdAt: '2024-07-18T00:00:00.000Z', bases: [{ id: 'meta-llama/Llama-3.1-8B' }] },
    checkedAt: '2026-12-11T04:00:00.000Z',
  });
  assert.match(html, /<h1>Is Llama-3\.1-8B-Instruct a Qwen model\?<\/h1>/);
  assert.match(html, /No evidence found\./);
  assert.match(html, /It declares <a href="https:\/\/huggingface\.co\/meta-llama\/Llama-3\.1-8B"/);
  assert.match(html, /That is not proof that it is not Qwen/);
  assert.match(html, /<meta name="robots" content="noindex, follow">/);
});

test('the about page keeps its disclaimers and its contact address', () => {
  const html = aboutPage();
  assert.match(html, /<h1>About Is It Qwen\?<\/h1>/);
  assert.match(html, /not affiliated with, endorsed by, or connected to Qwen or Alibaba/);
  assert.match(html, /mailto:dev@isitqwen\.com/);
  assert.match(html, /"@type":"AboutPage"/);
});

const facts = {
  generatedAt: '2026-12-11T03:47:50.000Z',
  trackingSince: '2026-12-10T19:43:53.000Z',
  releaseCount: 308,
  dayCount: 2,
  checked: 1107,
  qwen: 308,
  today: { date: '2026-12-11', models: 519, qwen: 159 },
  week: { models: 1107, qwen: 308 },
  topBases: [['Qwen/Qwen4-35B-A3B', 34]],
  latest: [release('org/model'), release('org/other', 'fingerprint', { ev: [{ tier: 'fingerprint', text: 'architecture is qwen3', ref: 'qwen3' }] })],
};

test('llms.txt states the facts and points at every page an assistant needs', () => {
  const text = llmsText(facts);
  assert.match(text, /^# Is It Qwen\?\n/);
  assert.match(text, /27\.8% of 1,107 checked since tracking began/);
  assert.match(text, /https:\/\/isitqwen\.com\/releases\//);
  assert.match(text, /https:\/\/isitqwen\.com\/model\/<organisation>\/<name>/);
  assert.match(text, /"No evidence found" means exactly that/);
  assert.match(text, /https:\/\/isitqwen\.com\/sitemaps\.xml/);
  assert.match(text, /dev@isitqwen\.com/);
});

test('llms-full.txt carries the prose and the newest releases as plain text', () => {
  const text = llmsFullText(facts);
  assert.match(text, /- \[org\/model\]\(https:\/\/isitqwen\.com\/model\/org\/model\) - fine-tune of Qwen\/Qwen3-8B \(Declared base, December 11, 2026\)/);
  assert.match(text, /### The evidence, strongest first/);
  assert.match(text, /\*\*Is this model a Qwen model\?\*\*/);
  assert.match(text, /not affiliated with, endorsed by, or connected to Qwen or Alibaba/);
  assert.doesNotMatch(text, /<(?:p|code|a|h[1-6]|li|ol|ul)\b/); // no markup left in the text
});

test('the official page lists every Qwen organisation release by year', () => {
  const html = officialPage({
    releases: [
      release('Qwen/Qwen4-35B-A3B', 'official', { t: '2026-12-03T02:45:46.000Z', ev: [{ tier: 'official', text: 'published by the Qwen org' }] }),
      release('Qwen/Qwen3-8B', 'official', { t: '2025-04-28T00:00:00.000Z', ev: [{ tier: 'official', text: 'published by the Qwen org' }] }),
      release('Qwen/Qwen-7B', 'official', { t: '2023-08-03T02:51:18.000Z', ev: [{ tier: 'official', text: 'published by the Qwen org' }] }),
    ],
  });
  assert.match(html, /<title>Official Qwen releases: every model from the Qwen team \| Is It Qwen\?<\/title>/);
  assert.match(html, /<h1>Official Qwen releases<\/h1>/);
  assert.match(html, /3 releases from the Qwen organisation, August 3, 2023 to December 3, 2026\./);
  assert.match(html, /<h2>2026<\/h2>/);
  assert.match(html, /<h2>2025<\/h2>/);
  assert.match(html, /<h2>2023<\/h2>/);
  assert.match(html, /href="\/model\/Qwen\/Qwen3-8B"/);
  assert.match(html, /"@type":"CollectionPage","name":"Official Qwen releases"/);
  assert.match(html, /"numberOfItems":3/);
  assert.match(html, /These are the releases everything else in the archive is built on/);
  assert.doesNotMatch(html, /undefined|NaN|\{[a-z]+\}/);
});

test('a day before tracking began says it holds only the publisher’s releases', () => {
  const html = dayPage({
    date: '2023-08-03',
    releases: [release('Qwen/Qwen-7B', 'official', { t: '2023-08-03T02:51:18.000Z', ev: [{ tier: 'official', text: 'published by the Qwen org' }] })],
    total: 1,
    trackingSince: '2026-12-10T19:43:53.000Z',
    officialOnly: true,
  });
  assert.match(html, /1 release from the Qwen organisation\./);
  assert.match(html, /The Qwen organisation&rsquo;s own releases on August 3, 2023/);
  assert.match(html, /The hourly feed began on December 10, 2026, so no other uploads are recorded for this date\./);
  assert.doesNotMatch(html, /Every model release on Hugging Face that carried evidence/);
  assert.match(html, /href="\/qwen\/">Official Qwen releases</);
});

test('the archive and the home page count the Qwen organisation’s own releases and link to them', () => {
  const archive = archivePage({
    result: { releases: [release('Qwen/Qwen3-8B', 'official')], total: 900, windowed: false },
    page: 1,
    perPage: 50,
    params: {},
    trackingSince: '2026-12-10T19:43:53.000Z',
    officialCount: 471,
    days: [{ date: '2026-12-11', count: 429 }],
  });
  assert.match(archive, /900 releases labelled Qwen, newest first\. Including <a href="\/qwen\/">471 from the Qwen organisation itself<\/a>\./);
  assert.match(archive, /including the Qwen organisation’s own releases\./);

  // The home page says less: one line about the archive, and the checker first.
  const home = homePage({ latest: { releases: [release('org/model')], total: 900 }, stats });
  assert.match(home, /900 releases archived since December 10, 2026, each with the evidence that decided it\./);
  assert.match(home, /<a href="\/qwen\/">Official releases<\/a>/);
  assert.ok(home.indexOf('id="check"') < home.indexOf('id="feed"'), 'the checker comes before the feed');
  assert.doesNotMatch(home, /how-title/, 'the method is on its own page, not on the home page');
});

test('the day index warns that days before tracking hold only official releases', () => {
  const html = releasesIndexPage({
    days: [
      { date: '2023-08-03', count: 1 },
      { date: '2026-12-11', count: 429 },
    ],
    stats,
    trackingSince: '2026-12-10T19:43:53.000Z',
    officialCount: 471,
    officialSince: '2023-08-03T02:51:18.000Z',
  });
  assert.match(html, /Days before tracking began hold only the Qwen organisation&rsquo;s own releases\./);
  assert.match(html, /href="\/qwen\/">Official Qwen releases</);
});

test('llms.txt points at the official releases and keeps the share honest', () => {
  const text = llmsText({ ...facts, officialCount: 471, officialSince: '2023-08-03T02:51:18.000Z' });
  assert.match(text, /https:\/\/isitqwen\.com\/qwen\//);
  assert.match(text, /including 471 published by the Qwen organisation itself back to August 3, 2023/);
  assert.match(text, /The Qwen organisation's own releases are archived but are not part of this share/);
});

test('the home page names the newest official Qwen release, and shows the feeds', () => {
  const html = homePage({
    latest: { releases: [release('org/model')], total: 2950 },
    stats,
    officialCount: 471,
    officialNewest: { id: 'Qwen/Qwen4-35B-A3B', t: '2026-12-03T02:45:46.000Z' },
  });
  assert.match(
    html,
    /<p class="latest" id="official-latest"><span class="label">From the Qwen team<\/span><a href="\/model\/Qwen\/Qwen4-35B-A3B">Qwen\/Qwen4-35B-A3B<\/a>, December 3, 2026\. <a href="\/qwen\/">Every official release<\/a><\/p>/,
  );
  // The feeds are visible in the footer, not only in the head.
  assert.match(html, /<a href="\/feed\.xml">RSS<\/a> &middot; <a href="\/feed\.json">JSON Feed<\/a> &middot; <a href="\/sitemaps\.xml">Sitemap<\/a>/);
  assert.match(html, /<a href="\/qwen\/">Official releases<\/a>/);
});

test('the official page names its newest release in the lede and the description', () => {
  const html = officialPage({
    releases: [
      release('Qwen/Qwen4-35B-A3B', 'official', { t: '2026-12-03T02:45:46.000Z', ev: [{ tier: 'official', text: 'published by the Qwen org' }] }),
      release('Qwen/Qwen-7B', 'official', { t: '2023-08-03T02:51:18.000Z', ev: [{ tier: 'official', text: 'published by the Qwen org' }] }),
    ],
  });
  assert.match(html, /The newest is <a href="\/model\/Qwen\/Qwen4-35B-A3B">Qwen\/Qwen4-35B-A3B<\/a>, released December 3, 2026\./);
  assert.match(html, /The newest is Qwen\/Qwen4-35B-A3B\. Each with its date and the base model it declares\./);
});

test('a page about one model previews that model, never the site card that says Yes', () => {
  const checked = homePage({ latest: { releases: [release('org/model')], total: 1 }, stats, checkId: 'org/model' });
  assert.match(checked, /<meta property="og:image" content="https:\/\/isitqwen\.com\/og\/org\/model\.png">/);

  const home = homePage({ latest: { releases: [release('org/model')], total: 1 }, stats });
  assert.match(home, /<meta property="og:image" content="https:\/\/isitqwen\.com\/og\.png">/);

  const failed = notFoundPage({ title: 'Busy', message: 'Too many models are being checked at once.', checkId: 'org/model' });
  assert.match(failed, /<meta property="og:image" content="https:\/\/isitqwen\.com\/og\/org\/model\.png">/);

  const unrelated = notFoundPage({ title: 'Page not found', message: 'There is nothing at this address.' });
  assert.match(unrelated, /<meta property="og:image" content="https:\/\/isitqwen\.com\/og\.png">/);
});

test('the home page offers the checker as a search-engine shortcut, and keeps recent checks', () => {
  const html = homePage({ latest: { releases: [release('org/model')], total: 1 }, stats });
  assert.match(html, /<code>https:\/\/isitqwen\.com\/\?check=%s<\/code>/);
  assert.match(html, /<p class="muted" id="recent" hidden><\/p>/);
});

test('a search that names a base model or a publisher points at what it means', () => {
  const html = archivePage({
    result: { releases: [], total: 0, windowed: true },
    page: 1,
    perPage: 50,
    params: { q: 'Qwen3-8B' },
    suggestions: [
      { kind: 'base', id: 'Qwen/Qwen3-8B', slug: 'qwen3-8b', count: 1204 },
      { kind: 'org', id: 'unsloth', count: 87 },
    ],
  });
  assert.match(
    html,
    /Also: <a href="\/base-model\/qwen\/qwen3-8b\/">1,204 fine-tunes of Qwen\/Qwen3-8B<\/a> &middot; <a href="\/models\/\?org=unsloth">87 releases by unsloth<\/a>/,
  );

  const plain = archivePage({ result: { releases: [], total: 0, windowed: false }, page: 1, perPage: 50, params: {} });
  assert.doesNotMatch(plain, /Also:/);
});

test('a verdict can be reported from the page that shows it', () => {
  const page = modelPage(release('org/model'), []);
  assert.match(page, /<a href="mailto:dev@isitqwen\.com\?subject=Verdict%20for%20org%2Fmodel&amp;body=[^"]+">Report it<\/a>/);

  const none = noEvidencePage({ id: 'org/model', model: { bases: [] }, checkedAt: '2026-12-11T04:00:00.000Z' });
  assert.match(none, /<a href="mailto:dev@isitqwen\.com\?subject=Verdict%20for%20org%2Fmodel&amp;body=[^"]+">Report it<\/a>/);
});

test('an archive list narrowed to a base model or a publisher can be followed', () => {
  const base = archivePage({ result: { releases: [], total: 0, windowed: true }, page: 1, perPage: 50, params: { base: 'Qwen/Qwen3-8B' } });
  assert.match(base, /<a href="\/feed\.xml\?base=Qwen%2FQwen3-8B">follow by RSS<\/a>/);

  const org = archivePage({ result: { releases: [], total: 0, windowed: true }, page: 1, perPage: 50, params: { org: 'unsloth' } });
  assert.match(org, /<a href="\/feed\.xml\?org=unsloth">follow by RSS<\/a>/);

  const plain = archivePage({ result: { releases: [], total: 0, windowed: false }, page: 1, perPage: 50, params: {} });
  assert.doesNotMatch(plain, /follow by RSS/);
});

test('a model page offers the badge as a preview, Markdown and HTML', () => {
  const html = modelPage(release('org/model'), []);
  assert.match(html, /<p class="badge-preview"><img src="\/badge\/org\/model\.svg" alt="Is it Qwen\? Yes"><\/p>/);
  assert.match(
    html,
    /\[!\[Is it Qwen\?\]\(https:\/\/isitqwen\.com\/badge\/org\/model\.svg\)\]\(https:\/\/isitqwen\.com\/model\/org\/model\)/,
  );
  assert.match(
    html,
    /&lt;a href=&quot;https:\/\/isitqwen\.com\/model\/org\/model&quot;&gt;&lt;img src=&quot;https:\/\/isitqwen\.com\/badge\/org\/model\.svg&quot; alt=&quot;Is it Qwen\? Yes&quot;&gt;&lt;\/a&gt;/,
  );
  assert.match(html, /Put the verdict on the model card\. The badge links back to this page, where the evidence is\./);
});

test('a Qwen base model links to its own page; any other base still points at Hugging Face', () => {
  const html = modelPage(release('org/model', 'declared', { ev: [{ tier: 'declared', relation: 'finetune', ref: 'Qwen/Qwen3-8B' }] }), []);
  assert.match(html, /<a href="\/base-model\/qwen\/qwen3-8b\/">Qwen\/Qwen3-8B<\/a>/);
  assert.doesNotMatch(html, /href="https:\/\/huggingface\.co\/Qwen\/Qwen3-8B"/);

  const other = modelPage(
    release('org/other', 'declared', { ev: [{ tier: 'declared', relation: 'finetune', ref: 'meta-llama/Llama-3.1-8B' }] }),
    [],
  );
  assert.match(other, /href="https:\/\/huggingface\.co\/meta-llama\/Llama-3\.1-8B" rel="noopener"/);
});
