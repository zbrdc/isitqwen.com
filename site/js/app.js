// Is it Qwen? — page behaviour: the feed, the checker and the numbers.
import {
  RELATION_PHRASES,
  TIER_LABELS,
  classify,
  fingerprintFromConfig,
  fromHuggingFace,
  isQwenId,
  looksLikeSecret,
  parseModelId,
  resolveQwenAncestry,
} from './classify.js';

const HF = 'https://huggingface.co';
const EXPAND = ['baseModels', 'cardData', 'tags', 'createdAt', 'pipeline_tag'];
const PAGE_SIZE = 50;
const LAST_SEEN_KEY = 'isitqwen:lastSeen';
const RECENT_KEY = 'isitqwen:recent';
const RECENT_LIMIT = 10;

/** When the visitor was last here, so the feed can mark what is new since. */
function readLastSeen() {
  try {
    return localStorage.getItem(LAST_SEEN_KEY);
  } catch {
    return null; // storage can be switched off: the feed then shows no marks
  }
}

function writeLastSeen(iso) {
  try {
    localStorage.setItem(LAST_SEEN_KEY, iso);
  } catch {
    // Nothing to do; the next visit simply has nothing to compare with.
  }
}

/** The models this browser checked, newest first. */
function readRecent() {
  try {
    const ids = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && !looksLikeSecret(id)).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

function renderRecent() {
  const box = $('#recent');
  const ids = readRecent();
  box.hidden = ids.length === 0;
  box.replaceChildren(
    'Recently checked: ',
    ...ids.flatMap((id, index) => [index > 0 ? ' · ' : '', h('a', { href: `/model/${encodeId(id)}`, text: id })]),
  );
}

function rememberCheck(id) {
  const ids = [id, ...readRecent().filter((other) => other !== id)].slice(0, RECENT_LIMIT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(ids));
  } catch {
    // The list is a convenience; the verdict is on the page either way.
  }
  renderRecent();
}

const KIND_LABELS = {
  finetune: 'Fine-tune',
  merge: 'Merge',
  adapter: 'Adapter',
  quantized: 'Quantized',
  other: 'Other',
};

const TASK_LABELS = {
  'text-generation': 'Text',
  'image-text-to-text': 'Vision',
  'text-to-image': 'Image',
  'image-to-image': 'Image edit',
  'text-to-video': 'Video',
  'image-to-video': 'Video',
  'automatic-speech-recognition': 'Speech',
  'text-to-speech': 'Voice',
  untagged: 'Untagged',
};

const $ = (selector) => document.querySelector(selector);

/** Build an element. Text always goes in as text nodes, never as markup. */
function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Formatting

const numberFormat = new Intl.NumberFormat('en');
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
const shortDateFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const TIME_UNITS = [
  ['year', 365 * 86400],
  ['month', 30 * 86400],
  ['week', 7 * 86400],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];

const num = (n) => numberFormat.format(n);
const pct = (part, whole) => (whole ? Math.round((100 * part) / whole) : 0);
const absoluteTime = (iso) => dateFormat.format(new Date(iso));
const shortDate = (date) => shortDateFormat.format(new Date(`${date}T00:00:00Z`));

function timeAgo(iso, now = Date.now()) {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  if (Math.abs(seconds) < 60) return 'just now';
  for (const [unit, size] of TIME_UNITS) {
    if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

const encodeId = (id) => id.split('/').map(encodeURIComponent).join('/');
const modelUrl = (id) => `${HF}/${encodeId(id)}`;
const looksLikeId = (value) => /^[^/\s]+\/[^/\s]+$/.test(value);

/** A link for a model id; anything else (a local path, say) stays plain text. */
function refNode(ref) {
  return looksLikeId(ref) ? h('a', { href: modelUrl(ref), rel: 'noopener', text: ref }) : ref;
}

/** Every archived release has a page of its own. */
const releaseHref = (release) => `/model/${encodeId(release.id)}`;

/** The nodes that spell out one piece of evidence. */
function evidenceNodes(ev) {
  if (!ev) return ['no evidence recorded'];
  if (ev.relation && ev.ref) {
    const nodes = [`${RELATION_PHRASES[ev.relation] || 'derived from'} `, refNode(ev.ref)];
    if (ev.via) nodes.push(', itself from ', refNode(ev.via));
    return nodes;
  }
  return [ev.text || ''];
}

// State

const state = {
  releases: [],
  archiveTotal: 0,
  ids: new Set(),
  loadedDays: new Set(),
  days: [],
  stats: null,
  filters: { kind: 'all', tier: 'all', task: 'all' },
  visible: PAGE_SIZE,
  view: 'qwen',
  rest: null,
  lastSeen: null,
};

/** A release is new when it came out after the visitor's last visit. */
const isNew = (release) => Boolean(state.lastSeen) && release.t > state.lastSeen;

function addReleases(releases) {
  for (const release of releases) {
    if (state.ids.has(release.id)) continue;
    state.ids.add(release.id);
    state.releases.push(release);
  }
  state.releases.sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
}

const kindOf = (release) => release.ev.find((ev) => ev.relation)?.relation || 'other';
const taskOf = (release) => release.task || 'untagged';
const taskLabel = (release) => TASK_LABELS[taskOf(release)] || taskOf(release).replace(/-/g, ' ');

function matches(release) {
  const f = state.filters;
  return (
    (f.kind === 'all' || kindOf(release) === f.kind) &&
    (f.tier === 'all' || release.tier === f.tier) &&
    (f.task === 'all' || taskOf(release) === f.task)
  );
}

async function loadJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) {
    const err = new Error(`${path}: HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// Hero

function renderHero() {
  const { today, last24h, total, trackingSince } = state.stats;
  const share = pct(today.qwen, today.models);

  $('#index-share').textContent = today.models ? `${share}%` : '–';
  $('#index-text').textContent = today.models
    ? `${num(today.qwen)} of ${num(today.models)} new models on Hugging Face today were Qwen.`
    : 'No models recorded yet today.';
  $('#index-fill').style.width = `${share}%`;
  // Two short lines, always: the space under the figure is reserved for them.
  const since = trackingSince ? shortDate(trackingSince.slice(0, 10)) : 'the start';
  $('#index-note').textContent = `Last 24 hours: ${pct(last24h.qwen, last24h.models)}%\nSince ${since}: ${num(total.qwen)} of ${num(total.models)} (${pct(total.qwen, total.models)}%)`;

  const latest = state.releases[0];
  const line = $('#latest');
  line.replaceChildren(h('span', { class: 'label', text: 'Latest' }));
  if (!latest) {
    line.append('Nothing recorded yet.');
    return;
  }
  line.append(
    h('a', { href: releaseHref(latest), text: latest.id }),
    `, ${timeAgo(latest.t)}: `,
    ...evidenceNodes(latest.ev[0]),
    '.',
  );
}

// Feed

const FILTER_GROUPS = [
  { key: 'kind', label: 'Kind', labels: KIND_LABELS, of: kindOf, limit: 8 },
  { key: 'tier', label: 'Evidence', labels: TIER_LABELS, of: (release) => release.tier, limit: 8 },
  { key: 'task', label: 'Task', labels: TASK_LABELS, of: taskOf, limit: 6 },
];

function chip(group, value, label, count) {
  return h(
    'button',
    {
      type: 'button',
      class: 'chip',
      'aria-pressed': String(state.filters[group.key] === value),
      'data-group': group.key,
      'data-value': value,
    },
    label,
    h('span', { class: 'n', text: num(count) }),
  );
}

function renderFilters() {
  const groups = FILTER_GROUPS.map((group) => {
    const counts = new Map();
    for (const release of state.releases) {
      const value = group.of(release);
      counts.set(value, (counts.get(value) || 0) + 1);
    }
    const selected = state.filters[group.key];
    const options = [...counts.entries()]
      .filter(([value]) => value !== selected)
      .sort((a, b) => b[1] - a[1])
      .slice(0, group.limit);
    if (selected !== 'all') options.unshift([selected, counts.get(selected) || 0]);

    return h(
      'div',
      { class: 'filter-group', role: 'group', 'aria-label': group.label },
      h('span', { class: 'label', text: group.label }),
      chip(group, 'all', 'All', state.releases.length),
      options.map(([value, count]) => chip(group, value, group.labels[value] || value.replace(/-/g, ' '), count)),
    );
  });
  $('#filters').replaceChildren(...groups);
}

function releaseRow(release) {
  const extra = release.ev.length > 1 ? ` +${release.ev.length - 1}` : '';
  return h(
    'li',
    { class: 'row' },
    h('span', { class: 'stamp', text: 'Qwen' }),
    h('a', { class: 'id', href: releaseHref(release), text: release.id }),
    h('time', { datetime: release.t, title: absoluteTime(release.t), text: timeAgo(release.t) }),
    h(
      'p',
      { class: 'evidence' },
      evidenceNodes(release.ev[0]),
      isNew(release) ? h('span', { class: 'tag tag--new', text: 'New' }) : null,
      h('span', { class: 'tag', title: 'Strongest evidence', text: `${TIER_LABELS[release.tier]}${extra}` }),
      h('span', { class: 'tag', text: taskLabel(release) }),
    ),
  );
}

function renderFeed() {
  const rows = state.releases.filter(matches);
  const fragment = document.createDocumentFragment();
  for (const release of rows.slice(0, state.visible)) fragment.append(releaseRow(release));
  $('#feed-list').replaceChildren(fragment);

  const unfiltered = state.filters.kind === 'all' && state.filters.tier === 'all' && state.filters.task === 'all';
  const total = unfiltered ? Math.max(rows.length, state.archiveTotal) : rows.length;
  const fresh = state.releases.filter(isNew).length;
  const since = fresh ? `, ${num(fresh)} new since your last visit` : '';
  $('#feed-count').textContent = rows.length
    ? `${num(Math.min(rows.length, state.visible))} of ${num(total)} shown, newest first${since}`
    : state.releases.length
      ? 'Nothing matches those filters.'
      : 'No releases recorded yet.';
  updateLoadMore(rows.length);
}

function nextOlderDay() {
  for (let i = state.days.length - 1; i >= 0; i--) {
    if (!state.loadedDays.has(state.days[i].date)) return state.days[i].date;
  }
  return null;
}

/** One button does both jobs: reveal more of what is loaded, then fetch older days. */
function updateLoadMore(total = state.releases.length) {
  const button = $('#load-more');
  const end = $('#feed-end');
  if (total > state.visible) {
    button.hidden = false;
    button.textContent = `Show ${num(Math.min(PAGE_SIZE, total - state.visible))} more`;
    button.dataset.action = 'more';
    end.hidden = true;
  } else if (nextOlderDay()) {
    button.hidden = false;
    button.textContent = 'Load older releases';
    button.dataset.action = 'older';
    end.hidden = true;
  } else {
    button.hidden = true;
    end.hidden = false;
    end.textContent = `That is the whole archive. Tracking since ${absoluteTime(state.stats.trackingSince)}.`;
  }
}

async function loadOlder() {
  const date = nextOlderDay();
  if (!date) return;
  const button = $('#load-more');
  button.disabled = true;
  try {
    // A day with no Qwen releases has no file; skip it.
    const day = await loadJson(`/data/days/${date}.json`).catch((err) => {
      if (err.status === 404) return null;
      throw err;
    });
    state.loadedDays.add(date);
    if (day) addReleases(day.releases);
    state.visible += PAGE_SIZE;
  } catch (err) {
    console.error(err);
    const end = $('#feed-end');
    end.hidden = false;
    end.textContent = 'Older releases could not be loaded. Try again.';
    return;
  } finally {
    button.disabled = false;
  }
  renderFilters();
  renderFeed();
}

// Checker: ask Hugging Face directly, then run the same classifier as the ingest.

function expandQuery(extra = {}) {
  const qs = new URLSearchParams(extra);
  for (const field of EXPAND) qs.append('expand[]', field);
  return qs;
}

async function hfJson(path) {
  const res = await fetch(HF + path, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) return null;
  return res.json();
}

async function hfModel(id) {
  const raw = await hfJson(`/api/models/${encodeId(id)}?${expandQuery()}`);
  return raw?.id ? fromHuggingFace(raw) : null;
}

async function hfSearch(query, limit = 8) {
  const raw = await hfJson(`/api/models?${expandQuery({ search: query, limit })}`);
  return Array.isArray(raw) ? raw.map(fromHuggingFace) : [];
}

async function hfBases(id) {
  const model = await hfModel(id);
  return model ? model.bases.map((base) => base.id) : null;
}

async function hfFingerprint(id) {
  for (const file of ['config.json', 'adapter_config.json']) {
    try {
      const res = await fetch(`${HF}/${encodeId(id)}/raw/main/${file}`, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const text = await res.text();
      if (text.length > 2_000_000 || !text.trimStart().startsWith('{')) continue;
      return fingerprintFromConfig(JSON.parse(text), file);
    } catch {
      // Not readable from the browser; treat it as no fingerprint.
    }
  }
  return null;
}

async function judge(model) {
  const baseIds = model.bases.map((base) => base.id).filter((id) => !isQwenId(id));
  const [fingerprint, lineage] = await Promise.all([
    hfFingerprint(model.id),
    resolveQwenAncestry(baseIds, hfBases, { maxDepth: 2 }),
  ]);
  model.fingerprint = fingerprint;
  return { model, ...classify(model, { lineage }) };
}

function sourceLink(model, ev) {
  const blob = (file) => h('a', { href: `${modelUrl(model.id)}/blob/main/${file}`, rel: 'noopener', text: file });
  if (ev.tier === 'fingerprint') return blob(model.fingerprint?.file || 'config.json');
  if (ev.tier === 'declared' && model.fingerprint?.baseModel === ev.ref) return blob(model.fingerprint.file);
  if (ev.tier === 'declared' || ev.tier === 'lineage') return blob('README.md');
  return h('a', { href: modelUrl(model.id), rel: 'noopener', text: 'model page' });
}

function checkRow({ model, verdict, evidence }) {
  const yes = verdict === 'yes';
  return h(
    'li',
    { class: 'row' },
    h('span', { class: yes ? 'stamp' : 'stamp stamp--no', text: yes ? 'Qwen' : 'No evidence' }),
    // The verdict has a page of its own, with a card to share; Hugging Face is one click from there.
    h('a', { class: 'id', href: `/model/${encodeId(model.id)}`, text: model.id }),
    model.createdAt
      ? h('time', { datetime: model.createdAt, title: absoluteTime(model.createdAt), 'data-prefix': 'released ', text: `released ${timeAgo(model.createdAt)}` })
      : h('span'),
    h(
      'div',
      { class: 'evidence' },
      yes
        ? h(
            'ul',
            { class: 'evidence-list' },
            evidence.map((ev) =>
              h(
                'li',
                {},
                h('span', { class: 'tag', text: TIER_LABELS[ev.tier] }),
                h('span', {}, evidenceNodes(ev)),
                h('span', { class: 'source' }, 'source: ', sourceLink(model, ev)),
              ),
            ),
          )
        : h('p', {
            class: 'verdict-note',
            text: 'Nothing in the repository points to Qwen. That is not proof it is not Qwen: a model can be a Qwen fine-tune and say nothing about it.',
          }),
    ),
  );
}

async function runCheck(query) {
  const box = $('#check-result');
  // A pasted address names one model; anything else is a search.
  const id = parseModelId(query);
  box.replaceChildren(h('p', { class: 'muted', text: `Checking “${id || query}”…` }));
  history.replaceState(null, '', `${location.pathname}?check=${encodeURIComponent(id || query)}`);

  let models;
  try {
    models = id ? [await hfModel(id)] : await hfSearch(query);
  } catch (err) {
    console.error(err);
    box.replaceChildren(h('p', { class: 'muted', text: 'Hugging Face could not be reached. Try again in a moment.' }));
    return;
  }
  const found = models.filter(Boolean);
  if (found.length === 0) {
    box.replaceChildren(h('p', { class: 'muted', text: `No public model on Hugging Face matches “${query}”.` }));
    return;
  }

  const judged = (await Promise.all(found.map((model) => judge(model).catch((err) => {
    console.error(err);
    return null;
  })))).filter(Boolean);
  if (judged.length === 0) {
    box.replaceChildren(h('p', { class: 'muted', text: 'Hugging Face could not be reached. Try again in a moment.' }));
    return;
  }

  box.replaceChildren(
    h('ol', { class: 'feed' }, judged.map(checkRow)),
    h('p', {
      class: 'muted note',
      text: found.length > 1 ? `Checked the first ${found.length} matches against Hugging Face just now.` : 'Checked against Hugging Face just now.',
    }),
  );
  // One model checked is worth keeping: it comes back on the next visit.
  if (found.length === 1 && !looksLikeSecret(found[0].id)) rememberCheck(found[0].id);
}

// Numbers

function renderRanked(list, rows, label) {
  if (rows.length === 0) {
    list.replaceChildren(h('li', { class: 'muted', text: 'Nothing yet.' }));
    return;
  }
  const max = rows[0][1];
  list.replaceChildren(
    ...rows.map(([key, count]) =>
      h(
        'li',
        {},
        h('span', { class: 'name' }, label(key)),
        h('span', { class: 'count', text: num(count) }),
        h('span', { class: 'meter', 'aria-hidden': 'true' }, h('span', { style: `width:${(100 * count) / max}%` })),
      ),
    ),
  );
}

function renderNumbers() {
  const { week, days } = state.stats;
  const shown = days.slice(-30);

  $('#chart').replaceChildren(
    ...shown.map((day) => {
      const share = pct(day.qwen, day.models);
      return h('span', {
        class: 'bar',
        style: `height:${Math.max(share, 1)}%`,
        title: `${day.date}: ${num(day.qwen)} of ${num(day.models)} new models were Qwen (${share}%)`,
      });
    }),
  );
  if (shown.length > 0) {
    const last = shown.at(-1);
    $('#chart').setAttribute(
      'aria-label',
      `Daily share of new models that were Qwen, ${shown.length} day${shown.length === 1 ? '' : 's'}. Latest: ${pct(last.qwen, last.models)}% on ${last.date}.`,
    );
    $('#chart-from').textContent = shortDate(shown[0].date);
    $('#chart-to').textContent = shortDate(last.date);
  }

  $('#numbers-note').textContent = `Last seven days: ${num(week.qwen)} of ${num(week.models)} new models were Qwen (${pct(week.qwen, week.models)}%).`;
  renderRanked($('#top-bases'), week.topBases, (id) => refNode(id));
  renderRanked($('#top-orgs'), week.topOrgs, (org) => h('a', { href: `${HF}/${encodeURIComponent(org)}`, rel: 'noopener', text: org }));
  renderRanked($('#tiers'), week.tiers, (tier) => TIER_LABELS[tier] || tier);
}

function refreshTimes() {
  for (const node of document.querySelectorAll('time[datetime]')) {
    node.textContent = `${node.dataset.prefix || ''}${timeAgo(node.getAttribute('datetime'))}`;
  }
  const updated = $('#updated');
  if (state.stats && updated) updated.textContent = `Updated ${timeAgo(state.stats.generatedAt)}.`;
}

// The second view of the feed: what the rest of Hugging Face is built on.

async function renderRest() {
  const list = $('#rest-list');
  if (!state.rest) {
    try {
      state.rest = await loadJson('/data/other-bases.json');
    } catch (err) {
      console.error(err);
      list.replaceChildren(h('li', { class: 'muted', text: 'This could not be loaded. Try reloading the page.' }));
      return;
    }
  }
  const { bases = [], declared = 0, since } = state.rest;
  const rows = bases.slice(0, 25).map((base) => [base.id, base.count]);
  renderRanked(list, rows, (id) => refNode(id));
  $('#rest-count').textContent = bases.length
    ? `${num(bases.length)} base models, named by ${num(declared)} uploads with no Qwen evidence${since ? ` since ${absoluteTime(since)}` : ''}.`
    : 'No base models have been counted yet.';
  if (bases.length > rows.length) $('#rest-all').textContent = `See all ${num(bases.length)} base models`;
}

function setView(view) {
  state.view = view;
  const rest = view === 'rest';
  for (const selector of ['#feed-count', '#filters', '#feed-list', '.feed-foot']) $(selector).hidden = rest;
  $('#rest').hidden = !rest;
  $('#feed-title').textContent = rest ? 'What the rest of Hugging Face is built on' : 'Latest releases';
  for (const button of document.querySelectorAll('#feed-views .view')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
  const url = new URL(location.href);
  if (rest) url.searchParams.set('view', 'rest');
  else url.searchParams.delete('view');
  history.replaceState(null, '', url);
  if (rest) renderRest();
  else renderFeed();
}

// Start

async function init() {
  renderRecent();
  $('#feed-views').addEventListener('click', (event) => {
    const button = event.target.closest('.view');
    if (button) setView(button.dataset.view);
  });
  $('#filters').addEventListener('click', (event) => {
    const button = event.target.closest('.chip');
    if (!button) return;
    state.filters[button.dataset.group] = button.dataset.value;
    state.visible = PAGE_SIZE;
    renderFilters();
    renderFeed();
  });
  $('#load-more').addEventListener('click', (event) => {
    if (event.currentTarget.dataset.action === 'older') loadOlder();
    else {
      state.visible += PAGE_SIZE;
      renderFeed();
    }
  });
  $('#check-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const query = $('#check-input').value.trim();
    if (query) runCheck(query);
  });

  try {
    const [latest, stats] = await Promise.all([loadJson('/data/latest.json'), loadJson('/data/stats.json')]);
    state.stats = stats;
    state.archiveTotal = latest.count ?? stats.total?.qwen ?? 0;
    state.days = stats.days;
    addReleases(latest.releases);
    state.lastSeen = readLastSeen();
    renderHero();
    renderFilters();
    renderFeed();
    renderNumbers();
    refreshTimes();
    // From here on, what this visit showed is what the next one compares against.
    writeLastSeen(state.releases[0]?.t ?? new Date().toISOString());
    if (new URLSearchParams(location.search).get('view') === 'rest') setView('rest');
  } catch (err) {
    console.error(err);
    $('#feed-count').textContent = 'The feed could not be loaded. Try reloading the page.';
  }

  const query = new URLSearchParams(location.search).get('check');
  if (query) {
    $('#check-input').value = query;
    runCheck(query);
  }
  setInterval(refreshTimes, 60_000);
}

init();
