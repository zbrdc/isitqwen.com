// Server-rendered pages: a model, the archive, the base-model hubs, the badge.
// All text that comes from Hugging Face goes through `esc` or `code`.
import { RELATION_PHRASES, TIER_LABELS } from '../site/js/classify.js';

const ORIGIN = 'https://isitqwen.com';
// Google Tag Manager, as high in the head as it goes.
const TAG_MANAGER = `<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-W5WRGHGS"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>`;
const NAV = [
  ['/#feed', 'Latest', 'latest'],
  ['/models/', 'Archive', 'archive'],
  ['/#check', 'Check', 'check'],
  ['/#numbers', 'Numbers', 'numbers'],
  ['/methodology/', 'Method', 'method'],
  ['/about/', 'About', 'about'],
  ['https://github.com/zbrdc/isitqwen.com', 'GitHub', 'github'],
];

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
const code = (text) => `<code>${esc(text)}</code>`;

const encodeId = (id) => id.split('/').map(encodeURIComponent).join('/');
const modelPath = (id) => `/model/${encodeId(id)}`;
const hfUrl = (id) => `https://huggingface.co/${encodeId(id)}`;
const looksLikeId = (value) => /^[^/\s]+\/[^/\s]+$/.test(value);
const hasPage = (release) => Boolean(release.tier);

const numberFormat = new Intl.NumberFormat('en');
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });
const num = (n) => numberFormat.format(n);
const formatDate = (iso) => dateFormat.format(new Date(iso));

/** A model id as a link to Hugging Face; anything else stays plain text. */
const refLink = (ref) => (looksLikeId(ref) ? `<a href="${esc(hfUrl(ref))}" rel="noopener">${esc(ref)}</a>` : esc(ref));

const SENTENCE = {
  finetune: 'a fine-tune of',
  merge: 'a merge of',
  adapter: 'an adapter on',
  quantized: 'a quantisation of',
};
const NOUN = { finetune: 'fine-tune', merge: 'merge', adapter: 'adapter', quantized: 'quantisation' };
const QUESTION = {
  finetune: 'a Qwen fine-tune',
  merge: 'a Qwen merge',
  adapter: 'a Qwen adapter',
  quantized: 'a Qwen quantisation',
};

/** The question a model page answers, in the words its evidence supports. */
function question(release) {
  const name = release.id.split('/')[1];
  const first = release.ev[0];
  const what = first && (first.tier === 'declared' || first.tier === 'lineage') ? QUESTION[first.relation] : null;
  return `Is ${name} ${what || 'a Qwen model'}?`;
}

function evidenceHtml(ev) {
  if (!ev) return 'no evidence recorded';
  if (ev.relation && ev.ref) {
    const phrase = RELATION_PHRASES[ev.relation] || 'derived from';
    return `${esc(phrase)} ${refLink(ev.ref)}${ev.via ? `, itself from ${refLink(ev.via)}` : ''}`;
  }
  return esc(ev.text || '');
}

function summary(release) {
  const { id, ev } = release;
  const first = ev[0];
  if (first.tier === 'official') {
    const declared = ev.find((e) => e.tier === 'declared' || e.tier === 'lineage');
    return `${id} is published by the Qwen organisation on Hugging Face.${declared ? ` It declares ${declared.ref} as its base model.` : ''}`;
  }
  if (first.tier === 'declared') {
    const refs = ev.filter((e) => e.tier === 'declared').map((e) => e.ref);
    const phrase = SENTENCE[first.relation] || 'derived from';
    return `${id} is ${phrase} ${refs.length > 1 ? `${refs.slice(0, -1).join(', ')} and ${refs.at(-1)}` : refs[0]}.`;
  }
  if (first.tier === 'lineage') {
    const phrase = SENTENCE[first.relation] || 'derived from';
    return `${id} is ${phrase} ${first.ref}, which is itself based on ${first.via}.`;
  }
  if (first.tier === 'fingerprint') {
    const file = release.fp?.file || 'config.json';
    if (release.b?.length) {
      return `${id} declares ${release.b.join(' and ')} as its base model, but its ${file} names a Qwen architecture (${first.ref}), which overrides the declaration.`;
    }
    return `${id} declares no base model, but its ${file} names a Qwen architecture (${first.ref}).`;
  }
  return `${id} is listed only because its name or a tag mentions Qwen. Nothing in its model card or its config file points to Qwen.`;
}

function evidenceRows(release) {
  const rows = [];
  const card = `${hfUrl(release.id)}/blob/main/README.md`;
  const blob = (file) => `<a href="${esc(`${hfUrl(release.id)}/blob/main/${file}`)}" rel="noopener">${esc(file)}</a>`;

  // A fingerprint that overrode a declared base: show what the model card said.
  if (release.tier === 'fingerprint' && release.b?.length) {
    rows.push(['Declared base', `${code('base_model')} is ${release.b.map(refLink).join(' and ')}`, `<a href="${esc(card)}" rel="noopener">model card</a>`]);
  }

  for (const ev of release.ev) {
    if (ev.tier === 'official') {
      rows.push(['Publisher', 'Published by the <a href="https://huggingface.co/Qwen" rel="noopener">Qwen</a> organisation', `<a href="${esc(hfUrl(release.id))}" rel="noopener">model page</a>`]);
    } else if (ev.tier === 'declared') {
      rows.push(['Declared base', `${code('base_model')} is ${refLink(ev.ref)} (${esc(NOUN[ev.relation] || 'derived')})`, `<a href="${esc(card)}" rel="noopener">model card</a>`]);
    } else if (ev.tier === 'lineage') {
      const phrase = RELATION_PHRASES[ev.relation] || 'derived from';
      rows.push(['Base-model lineage', `${refLink(ev.ref)} is ${esc(phrase)} ${refLink(ev.via)}`, `<a href="${esc(card)}" rel="noopener">model card</a>`]);
    } else if (ev.tier === 'fingerprint') {
      rows.push(['Architecture', `The config names ${code(ev.ref)}`, blob(release.fp?.file || 'config.json')]);
    } else if (ev.tier === 'name') {
      rows.push(['Name or tag', esc(ev.text || 'the name or a tag mentions Qwen'), `<a href="${esc(hfUrl(release.id))}" rel="noopener">model page</a>`]);
    }
  }

  const fp = release.fp;
  if (fp) {
    if (fp.modelType) rows.push(['model_type', code(fp.modelType), blob(fp.file)]);
    if (fp.architectures?.length) rows.push(['architectures', fp.architectures.map(code).join(', '), blob(fp.file)]);
    if (fp.vocabSize) rows.push(['Vocabulary size', num(fp.vocabSize), blob(fp.file)]);
  }
  return rows;
}

function releaseRow(release) {
  const href = hasPage(release) ? modelPath(release.id) : hfUrl(release.id);
  return `<li class="row">
<span class="stamp">Qwen</span>
<a class="id" href="${esc(href)}">${esc(release.id)}</a>
<time datetime="${esc(release.t)}">${esc(formatDate(release.t))}</time>
<p class="evidence">${evidenceHtml(release.ev[0])}<span class="tag">${esc(TIER_LABELS[release.tier] || release.tier)}</span></p>
</li>`;
}

export function layout({ title, description, canonical, active = '', body, jsonLd = '', noindex = false }) {
  const nav = NAV.map(([href, label, key]) => {
    const external = href.startsWith('http');
    return `<a href="${href}"${external ? ' rel="noopener"' : ''}${key === active ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
${TAG_MANAGER}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ''}<meta property="og:type" content="article">
<meta property="og:site_name" content="Is It Qwen?">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="https://isitqwen.com/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Is It Qwen? Yes. A satire, but the evidence is real.">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f4f1ea">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="Is It Qwen?" href="/feed.xml">
<link rel="stylesheet" href="/css/styles.css">
${jsonLd ? `<script type="application/ld+json">${jsonLd.replace(/</g, '\\<')}</script>\n` : ''}</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="masthead">
<a class="wordmark" href="/">isitqwen.com</a>
<nav aria-label="Primary">
${nav}
</nav>
</header>
<main id="main">
${body}
</main>
<footer class="footer">
<p>A satire, but the evidence is real. Not affiliated with Qwen or Alibaba.</p>
<p>Data from the <a href="https://huggingface.co/docs/hub/api">Hugging Face API</a>.</p>
<p><a href="/qwendex/">The Qwendex</a> &middot; <a href="/not-qwen/">Models that are not Qwen</a> &middot; <a href="/models/">Archive</a> &middot; <a href="/about/">Contact</a> &middot; <a href="https://github.com/zbrdc/isitqwen.com" rel="noopener">Source</a></p>
</footer>
</body>
</html>
`;
}

export function modelPage(release, related) {
  const [org] = release.id.split('/');
  const url = ORIGIN + modelPath(release.id);
  const lede = summary(release);
  const description = lede.length > 155 ? `${lede.slice(0, 152)}...` : lede;
  const nameOnly = release.tier === 'name';
  const title = `${question(release)} ${nameOnly ? 'Name only.' : 'Yes.'}`;
  const checked = release.c || release.t;

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        headline: title,
        description,
        datePublished: release.t,
        dateModified: checked,
        mainEntityOfPage: url,
        author: { '@id': `${ORIGIN}/#organization` },
        publisher: { '@id': `${ORIGIN}/#organization` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Is It Qwen?', item: `${ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Archive', item: `${ORIGIN}/models/` },
          { '@type': 'ListItem', position: 3, name: release.id },
        ],
      },
    ],
  });

  const rows = evidenceRows(release)
    .map(([what, says, source]) => `<tr><th scope="row">${esc(what)}</th><td>${says}</td><td>${source}</td></tr>`)
    .join('\n');

  const relatedHtml = related.length
    ? `<ul class="related">\n${related.map((r) => `<li><a href="${esc(hasPage(r) ? modelPath(r.id) : hfUrl(r.id))}">${esc(r.id)}</a></li>`).join('\n')}\n</ul>`
    : '<p class="muted">Nothing else from the same day shares a base model or a publisher.</p>';

  const badge = `[![Is it Qwen?](${ORIGIN}/badge/${encodeId(release.id)}.svg)](${url})`;

  const body = `<article class="section model">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span><a href="/models/">Archive</a></span><span>${esc(org)}</span></nav>
<p class="eyebrow">${esc(org)}</p>
<h1>${esc(question(release))}</h1>
<p class="verdict${nameOnly ? ' verdict--name' : ''}"><span class="stamp stamp--big${nameOnly ? ' stamp--name' : ''}">${nameOnly ? 'Name only' : 'Qwen'}</span><span class="verdict-text">${nameOnly ? 'The name says so.' : 'Yes.'}</span></p>
<p class="lede">${esc(lede)}</p>

<h2>Evidence</h2>
<div class="table-wrap">
<table class="evidence-table">
<thead><tr><th scope="col">Evidence</th><th scope="col">What it says</th><th scope="col">Source</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
</div>

<h2>Facts</h2>
<dl class="facts">
<dt>Model</dt><dd><a href="${esc(hfUrl(release.id))}" rel="noopener">${esc(release.id)}</a></dd>
<dt>Publisher</dt><dd><a href="${esc(hfUrl(org))}" rel="noopener">${esc(org)}</a></dd>
<dt>Released</dt><dd><time datetime="${esc(release.t)}">${esc(formatDate(release.t))}</time></dd>
${release.task ? `<dt>Task</dt><dd>${esc(release.task.replace(/-/g, ' '))}</dd>\n` : ''}<dt>Checked</dt><dd><time datetime="${esc(checked)}">${esc(formatDate(checked))}</time></dd>
</dl>

<h2>Related models</h2>
${relatedHtml}

${nameOnly ? '<h2>Badge</h2>\n<p class="muted">There is no badge for a name-only match: a badge would claim more than the evidence does.</p>' : `<h2>Badge</h2>
<p>For a model card, to link back to this verdict:</p>
<pre class="embed"><code>${esc(badge)}</code></pre>`}
</article>`;

  // A name-only match is a page you can read, not one search engines should rank.
  return layout({ title: `${title} | Is It Qwen?`, description, canonical: url, active: 'archive', body, jsonLd, noindex: nameOnly });
}

function pageHref(params, page) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && key !== 'page') qs.set(key, value);
  }
  if (page > 1) qs.set('page', String(page));
  const query = qs.toString();
  return `/models/${query ? `?${query}` : ''}`;
}

/** The two ways to look at the archive: the Qwen releases, or what the rest is built on. */
function viewTabs(current) {
  const tab = (href, label, active) =>
    `<a class="view" href="${href}"${active ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<nav class="views" aria-label="What to show">
${tab('/models/', 'Qwen releases', current === 'releases')}
${tab('/models/?view=rest', 'What the rest of Hugging Face is built on', current === 'rest')}
</nav>`;
}

/** The other side of the archive: the base models named by uploads with no Qwen evidence. */
function restPage(rest) {
  const bases = rest?.bases ?? [];
  const since = rest?.since ? ` since ${formatDate(rest.since)}` : '';
  const rows = bases.slice(0, 100).map((base) => [refLink(base.id), num(base.count)]);
  const body = `<section class="section">
${viewTabs('rest')}
<div class="section-head">
<h1>What the rest of Hugging Face is built on</h1>
<p class="muted">${rows.length ? `${num(bases.length)} base models, named by ${num(rest.declared ?? 0)} uploads with no Qwen evidence${since}.` : 'No base models have been counted yet.'}</p>
</div>
<p class="lede">Every new upload is checked for evidence of Qwen. These are the base models declared by the ones that showed none. That is not proof that they are not Qwen: it means nothing in the model card or the config file pointed to Qwen.</p>
${rows.length ? dataTable(['Base model', 'Uploads'], rows) : ''}
${bases.length > rows.length ? `<p class="muted">The ${num(rows.length)} most common of ${num(bases.length)}.</p>` : ''}
<p class="more"><a href="/not-qwen/">See the uploads with no Qwen evidence</a> &middot; <a href="/models/">Back to the Qwen releases</a></p>
</section>`;
  return layout({
    title: 'What the rest of Hugging Face is built on | Is It Qwen?',
    description: `The base models declared by Hugging Face uploads that showed no evidence of being Qwen${since}.`,
    canonical: `${ORIGIN}/models/?view=rest`,
    active: 'archive',
    body,
  });
}

export function archivePage({ result, page, perPage, params, trackingSince, view = 'releases', rest = null }) {
  if (view === 'rest') return restPage(rest);
  const { releases, total, windowed } = result;
  const shown = releases.length;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const since = trackingSince ? ` since ${formatDate(trackingSince)}` : '';
  const filters = [
    params.q && ['Search', params.q],
    params.base && ['Base model', params.base],
    params.org && ['Publisher', params.org],
    params.tier && ['Evidence', TIER_LABELS[params.tier] || params.tier],
    params.task && ['Task', params.task],
  ].filter(Boolean);

  const filtered = filters.length > 0;
  const pager =
    page > 1 || page < lastPage
      ? `<nav class="pager" aria-label="Pagination">
${page > 1 ? `<a class="button" href="${esc(pageHref(params, page - 1))}">Newer</a>` : ''}
${page < lastPage ? `<a class="button" href="${esc(pageHref(params, page + 1))}">Older</a>` : ''}
</nav>`
      : '';

  const body = `<section class="section">
${viewTabs('releases')}
<div class="section-head">
<h1>Archive</h1>
<p class="muted">${num(total)} ${windowed ? 'matching releases in the last 30 days' : `releases labelled Qwen${since}`}.</p>
</div>
<form class="check-form" action="/models/" method="get" role="search">
<label class="visually-hidden" for="q">Search model ids</label>
<input id="q" name="q" type="search" value="${esc(params.q || '')}" placeholder="Search model ids" autocomplete="off">
${params.base ? `<input type="hidden" name="base" value="${esc(params.base)}">` : ''}
<button type="submit" class="button button-primary">Search</button>
</form>
${filters.length ? `<p class="filters-note">${filters.map(([label, value]) => `${esc(label)}: <strong>${esc(value)}</strong>`).join(' &middot; ')} &middot; <a href="/models/">clear</a></p>` : ''}
${shown ? `<ol class="feed">\n${releases.map(releaseRow).join('\n')}\n</ol>` : '<p class="muted">Nothing matches.</p>'}
${pager}
</section>`;

  return layout({
    title: 'Archive of Qwen releases | Is It Qwen?',
    description: `Every model release labelled Qwen${since}, newest first.`,
    // A search or a filter is a view of the archive, not a page of its own. Plain
    // pages are each their own canonical page, so the deeper ones can be crawled.
    canonical: filtered ? `${ORIGIN}/models/` : page > 1 ? `${ORIGIN}/models/?page=${page}` : `${ORIGIN}/models/`,
    noindex: filtered,
    active: 'archive',
    body,
  });
}

export function baseHubPage({ bases, latest, total }) {
  const rows = bases
    .slice(0, 200)
    .map(
      (base) =>
        `<tr><th scope="row"><a href="/base-model/qwen/${esc(base.slug)}/">${esc(base.id)}</a></th><td>${num(base.count)}</td><td><time datetime="${esc(base.latest)}">${esc(formatDate(base.latest))}</time></td></tr>`,
    )
    .join('\n');

  const body = `<section class="section">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>Qwen fine-tunes</span></nav>
<div class="section-head">
<h1>Qwen fine-tunes</h1>
<p class="muted">${num(total)} releases in the archive.</p>
</div>
<p class="lede">These are the Qwen base models that new releases descend from: fine-tunes, merges, adapters and quantisations. Each page lists what was built on that base.</p>
<div class="table-wrap">
<table class="evidence-table">
<thead><tr><th scope="col">Base model</th><th scope="col">Releases</th><th scope="col">Newest</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
</div>
<h2>Latest releases</h2>
<ol class="feed">
${latest.map(releaseRow).join('\n')}
</ol>
<p class="more"><a href="/models/">Browse the full archive</a></p>
</section>`;

  return layout({
    title: 'Qwen fine-tunes: models based on Qwen | Is It Qwen?',
    description: `The Qwen base models behind ${num(total)} new releases, and the models fine-tuned, merged, adapted or quantized from them.`,
    canonical: `${ORIGIN}/base-model/qwen/`,
    active: 'archive',
    body,
  });
}

export function basePage({ base, result }) {
  const name = base.id.split('/')[1];
  const shown = result.releases.length;
  const body = `<section class="section">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span><a href="/base-model/qwen/">Qwen fine-tunes</a></span><span>${esc(name)}</span></nav>
<div class="section-head">
<h1>${esc(name)} fine-tunes</h1>
<p class="muted">${num(base.count)} ${base.count === 1 ? 'release' : 'releases'}</p>
</div>
<p class="lede">${num(base.count)} models in the archive are based on ${refLink(base.id)}.${
    shown < base.count ? ` Showing the newest ${num(shown)}, from the last 60 days.` : ''
  }</p>
${shown ? `<ol class="feed">\n${result.releases.map(releaseRow).join('\n')}\n</ol>` : '<p class="muted">None in the last 60 days.</p>'}
<p class="more"><a href="/models/?base=${encodeURIComponent(base.id)}">Browse the archive filtered by this base</a></p>
</section>`;

  return layout({
    title: `${name} fine-tunes | Is It Qwen?`,
    description: `${num(base.count)} models based on ${base.id}, with the evidence for each.`,
    canonical: `${ORIGIN}/base-model/qwen/${base.slug}/`,
    active: 'archive',
    body,
  });
}

export function notFoundPage({ title, message, checkId }) {
  const body = `<section class="section prose">
<h1>${esc(title)}</h1>
<p class="lede">${esc(message)}</p>
<p>${checkId ? `<a href="/?check=${encodeURIComponent(checkId)}">Check this model now</a>, or <a href="/models/">browse the archive</a>.` : '<a href="/models/">Browse the archive</a>.'}</p>
</section>`;
  return layout({ title: `${title} | Is It Qwen?`, description: message, canonical: `${ORIGIN}/`, noindex: true, body });
}

/* The Qwendex and the uploads with no Qwen evidence */

const TIER_ORDER = ['official', 'declared', 'lineage', 'fingerprint', 'name'];
const RELATION_LABELS = { finetune: 'Fine-tune', merge: 'Merge', adapter: 'Adapter', quantized: 'Quantisation' };
const pct = (value) => `${value.toFixed(1)}%`;

/** Replace {token} in the prose with a figure. Unknown tokens are left alone. */
function fill(text, figures) {
  return text.replace(/\{(\w+)\}/g, (match, key) => (key in figures ? figures[key] : match));
}

function dataTable(head, rows) {
  const body = rows
    .map((cells) => `<tr>${cells.map((cell, i) => (i === 0 ? `<th scope="row">${cell}</th>` : `<td>${cell}</td>`)).join('')}</tr>`)
    .join('\n');
  return `<div class="table-wrap">
<table class="evidence-table">
<thead><tr>${head.map((label) => `<th scope="col">${esc(label)}</th>`).join('')}</tr></thead>
<tbody>
${body}
</tbody>
</table>
</div>`;
}

const TABLES = {
  tiers(summary) {
    const rows = TIER_ORDER.map((tier) => {
      const count = summary.tiers[tier] ?? 0;
      return [esc(TIER_LABELS[tier]), num(count), summary.releases ? pct((100 * count) / summary.releases) : '–'];
    });
    return dataTable(['Evidence', 'Releases', 'Share'], rows);
  },
  bases(summary) {
    if (summary.bases.length === 0) return '<p class="muted">No base models were declared.</p>';
    return dataTable(['Base model', 'Releases'], summary.bases.map((base) => [refLink(base.id), num(base.count)]));
  },
  otherBases(summary) {
    if (!summary.otherBases || summary.otherBases.length === 0) return '<p class="muted">No base models were declared.</p>';
    return dataTable(['Base model', 'Uploads'], summary.otherBases.map((base) => [refLink(base.id), num(base.count)]));
  },
  relations(summary) {
    const rows = Object.entries(RELATION_LABELS).map(([key, label]) => [esc(label), num(summary.relations[key] ?? 0)]);
    return dataTable(['Kind', 'Releases'], rows);
  },
  publishers(summary) {
    if (summary.orgs.length === 0) return '<p class="muted">No releases yet.</p>';
    const rows = summary.orgs.map((org) => [
      `<a href="${esc(`https://huggingface.co/${encodeURIComponent(org.id)}`)}" rel="noopener">${esc(org.id)}</a>`,
      num(org.count),
    ]);
    return dataTable(['Publisher', 'Releases'], rows);
  },
};

/** One bar per day: the share of that day's uploads with Qwen evidence. */
function shareChart(days, average) {
  const counted = days.filter((d) => d.models > 0);
  if (counted.length === 0) return '';
  const width = 640;
  const height = 180;
  const pad = 12;
  const label = 22;
  const plot = height - pad - label;
  const slot = (width - pad * 2) / counted.length;
  const bar = Math.max(3, Math.min(30, slot * 0.72));
  const y = (value) => pad + plot - (Math.min(100, value) / 100) * plot;
  const bars = counted.map((d, i) => {
    const share = (100 * d.qwen) / d.models;
    const x = pad + i * slot + (slot - bar) / 2;
    const title = `${formatDate(d.date)}: ${num(d.qwen)} of ${num(d.models)} uploads (${share.toFixed(0)}%)`;
    return `<g><title>${esc(title)}</title><rect x="${x.toFixed(1)}" y="${y(share).toFixed(1)}" width="${bar.toFixed(1)}" height="${(y(0) - y(share)).toFixed(1)}"/><text x="${(x + bar / 2).toFixed(1)}" y="${height - 7}" text-anchor="middle">${Number(d.date.slice(8, 10))}</text></g>`;
  });
  const description = `Daily share of uploads with Qwen evidence, ${formatDate(counted[0].date)} to ${formatDate(counted.at(-1).date)}. The average for the period was ${pct(average)}.`;
  return `<figure class="share-chart">
<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(description)}">
<title>${esc(description)}</title>
<line class="chart-average" x1="${pad}" x2="${width - pad}" y1="${y(average).toFixed(1)}" y2="${y(average).toFixed(1)}"/>
${bars.join('\n')}
</svg>
<figcaption>Daily share of uploads with Qwen evidence, with the day of the month under each bar. The dashed line is the average for the period, ${pct(average)}.</figcaption>
</figure>`;
}

function issueFigures(summary) {
  const top = summary.bases[0];
  const otherTop = summary.otherBases?.[0] ?? null;
  const top5 = summary.bases.slice(0, 5).reduce((sum, base) => sum + base.count, 0);
  return {
    since: summary.first ? formatDate(summary.first) : 'the start of tracking',
    through: summary.last ? formatDate(summary.last) : 'today',
    checked: num(summary.checked),
    qwen: num(summary.qwen),
    share: pct(summary.share),
    declared: num(summary.tiers.declared ?? 0),
    lineage: num(summary.tiers.lineage ?? 0),
    fingerprint: num(summary.tiers.fingerprint ?? 0),
    nameOnly: num(summary.tiers.name ?? 0),
    withBase: num(summary.withBase),
    bases: num(summary.baseCount),
    topBase: top ? top.id : 'none',
    topBaseCount: num(top ? top.count : 0),
    top5Share: summary.releases ? pct((100 * top5) / summary.releases) : '0.0%',
    adapters: num(summary.relations.adapter ?? 0),
    finetunes: num(summary.relations.finetune ?? 0),
    quantized: num(summary.relations.quantized ?? 0),
    merges: num(summary.relations.merge ?? 0),
    publishers: num(summary.publisherCount),
    oneOff: num(summary.oneOff),
    otherWithBase: num(summary.otherWithBase ?? 0),
    otherBases: num(summary.otherBaseCount ?? 0),
    otherTopBase: otherTop ? otherTop.id : 'none',
    otherTopBaseCount: num(otherTop ? otherTop.count : 0),
  };
}

export function qwendexIndexPage({ issues, months }) {
  const rows = [...issues]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((issue) => {
      const totals = months?.months.find((m) => m.month === issue.month);
      const meta =
        totals && totals.models > 0
          ? `Issue ${num(issue.number)} &middot; ${pct((100 * totals.qwen) / totals.models)} of ${num(totals.models)} uploads`
          : `Issue ${num(issue.number)}`;
      return `<li><a href="/qwendex/${esc(issue.month)}/">${esc(issue.title)}</a><p class="issue-meta">${meta}</p></li>`;
    })
    .join('\n');

  const body = `<section class="section">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>The Qwendex</span></nav>
<h1>The Qwendex</h1>
<p class="lede">The share of new Hugging Face uploads that are Qwen, written up once a month.</p>
<div class="prose">
<p>Every hour the site reads the newest uploads, checks each one for evidence of Qwen and keeps a running count. The Qwendex is that count. Once a month the figures are written up: where the evidence came from, which base models were behind it, and who published the releases.</p>
</div>
<ol class="issue-list">
${rows}
</ol>
</section>`;

  return layout({
    title: 'The Qwendex | Is It Qwen?',
    description: 'The share of new Hugging Face uploads that are Qwen, with a monthly write-up of the evidence, the base models and the publishers behind it.',
    canonical: `${ORIGIN}/qwendex/`,
    body,
  });
}

export function qwendexIssuePage({ issue, summary, updatedAt }) {
  const figures = issueFigures(summary);
  const url = `${ORIGIN}/qwendex/${issue.month}/`;
  const description = fill(issue.description, figures);

  const sections = issue.sections
    .map((section) => {
      const paragraphs = section.body.map((text) => `<p>${esc(fill(text, figures))}</p>`).join('\n');
      const extra = section.chart ? shareChart(summary.days, summary.share) : section.table ? TABLES[section.table](summary) : '';
      return `<h2>${esc(section.heading)}</h2>\n${paragraphs}${extra ? `\n${extra}` : ''}`;
    })
    .join('\n\n');

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: issue.title,
    description,
    datePublished: issue.published,
    dateModified: updatedAt || issue.published,
    mainEntityOfPage: url,
    author: { '@id': `${ORIGIN}/#organization` },
    publisher: { '@id': `${ORIGIN}/#organization` },
  });

  const body = `<article class="section prose issue">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span><a href="/qwendex/">The Qwendex</a></span><span>${esc(issue.month)}</span></nav>
<p class="eyebrow">The Qwendex &middot; Issue ${num(issue.number)}</p>
<h1>${esc(issue.title)}</h1>
<p class="lede">${esc(fill('Qwen was {share} of the {checked} models uploaded to Hugging Face between {since} and {through}.', figures))}</p>
${issue.note ? `<p class="issue-note">${esc(issue.note)}</p>\n` : ''}${sections}
<p class="more"><a href="/qwendex/">All issues</a> &middot; <a href="/models/">Browse the archive</a> &middot; <a href="/not-qwen/">Models that are not Qwen</a></p>
</article>`;

  return layout({ title: `${issue.title} | Is It Qwen?`, description, canonical: url, body, jsonLd });
}

function otherRow(other) {
  const card = `<a href="${esc(`${hfUrl(other.id)}/blob/main/README.md`)}" rel="noopener">model card</a>`;
  const bases = other.b ?? [];
  const config = other.cf
    ? `<a href="${esc(`${hfUrl(other.id)}/blob/main/${other.cf}`)}" rel="noopener">${esc(other.cf)}</a> ${other.mt ? `reports ${code(other.mt)}` : other.ar ? `names ${code(other.ar)}` : 'names no model type'}`
    : 'no config file could be read';
  const what = `${bases.length > 0 ? `declares ${bases.map(refLink).join(' and ')} as its base model` : 'declares no base model'} &middot; ${config} &middot; ${card}`;
  return `<li class="row">
<span class="stamp stamp--no">No evidence</span>
<a class="id" href="${esc(hfUrl(other.id))}" rel="noopener">${esc(other.id)}</a>
<time datetime="${esc(other.t)}">${esc(formatDate(other.t))}</time>
<p class="evidence">${what}</p>
</li>`;
}

export function notQwenPage({ stats, ledger, releases = [], total = 0, page = 1, pages = 1, q = '', oldest = null }) {
  const totals = stats?.total ?? { models: 0, qwen: 0 };
  const checked = totals.models;
  const other = checked - totals.qwen;
  const share = checked > 0 ? (100 * other) / checked : 0;
  const since = stats?.trackingSince;
  const ledgerSince = ledger?.since ? formatDate(ledger.since) : null;
  // Uploads that were counted as no-evidence but are no longer listed by
  // Hugging Face cannot be in the ledger; say so rather than leave a gap.
  const unlisted = q ? 0 : Math.max(0, other - total);
  const searching = Boolean(q);

  const meanings = ledger
    ? `<ul class="meanings">
<li><strong>A base model that is not Qwen.</strong> ${num(ledger.declared)} of the uploads counted since ${esc(ledgerSince)} name a base model that is not Qwen. Their config files are read as well: a Qwen architecture there would override the declaration, and none did.</li>
<li><strong>Nothing declared.</strong> ${num(ledger.none)} declare no base model at all. The config file is then the only place left to look, and none names a Qwen architecture, or they would be counted as Qwen.</li>
</ul>`
    : '<p class="muted">This part of the ledger starts with the next hourly run.</p>';

  const baseRows = (ledger?.bases ?? []).slice(0, 25).map((base) => [refLink(base.id), num(base.count)]);
  const allBases = ledger?.bases?.length ?? 0;
  const basesHtml = baseRows.length
    ? `<p>The base models declared by uploads with no Qwen evidence, counted since ${esc(ledgerSince)}.</p>
${dataTable(['Base model', 'Uploads'], baseRows)}${allBases > baseRows.length ? `\n<p class="muted"><a href="/models/?view=rest">See all ${num(allBases)} base models</a></p>` : ''}`
    : '<p class="muted">No base models have been counted yet.</p>';

  // The explanation belongs on the first page; the rest is the list.
  const intro =
    page === 1 && !searching
      ? `<p class="lede">${num(other)} of them, ${pct(share)}, showed no evidence of being Qwen. That is not proof that they are not: it means nothing in the model card pointed to Qwen and, where the config file could be read, it did not either.</p>

<h2>What &ldquo;no evidence&rdquo; means here</h2>
${meanings}
<p class="lede">A model can still be a Qwen fine-tune and say nothing about it: a base model can be left out of the card, and a config can be rewritten.</p>

<h2>What the rest of Hugging Face is built on</h2>
${basesHtml}
`
      : '';

  const href = (target) => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (target > 1) qs.set('page', String(target));
    const query = qs.toString();
    return `/not-qwen/${query ? `?${query}` : ''}`;
  };
  const pager =
    pages > 1
      ? `<nav class="pager" aria-label="Pagination">
${page > 1 ? `<a class="button" href="${esc(href(page - 1))}">Newer</a>` : ''}
${page < pages ? `<a class="button" href="${esc(href(page + 1))}">Older</a>` : ''}
</nav>`
      : '';

  const body = `<section class="section">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>Models that are not Qwen</span></nav>
<div class="section-head">
<h1>Models that are not Qwen</h1>
<p class="muted">${num(checked)} uploads checked${since ? ` since ${esc(formatDate(since))}` : ''}.</p>
</div>
${intro}
<h2>${searching ? 'Search results' : 'Uploads with no Qwen evidence'}</h2>
<p class="muted">${num(total)} ${searching ? `matching &ldquo;${esc(q)}&rdquo;` : 'in the ledger'}${oldest && !searching ? `, the oldest from ${esc(formatDate(oldest))}` : ''}${pages > 1 ? ` &middot; page ${page} of ${pages}` : ''}.</p>
${unlisted ? `<p class="muted">${unlisted === 1 ? 'One of those uploads is' : `${num(unlisted)} of those uploads are`} no longer listed by Hugging Face, so ${unlisted === 1 ? 'it is' : 'they are'} not in the ledger.</p>` : ''}
<form class="check-form" action="/not-qwen/" method="get" role="search">
<label class="visually-hidden" for="q">Search model ids</label>
<input id="q" name="q" type="search" value="${esc(q)}" placeholder="Search model ids" autocomplete="off">
<button type="submit" class="button button-primary">Search</button>
</form>
${releases.length ? `<ol class="feed">\n${releases.map(otherRow).join('\n')}\n</ol>` : '<p class="muted">Nothing matches.</p>'}
${pager}
<p class="more"><a href="/#check">Check a model</a> &middot; <a href="/methodology/">How a verdict is reached</a></p>
</section>`;

  return layout({
    title: `Models that are not Qwen${searching ? `: ${q}` : page > 1 ? `, page ${page}` : ''} | Is It Qwen?`,
    description: 'The Hugging Face uploads with no evidence of Qwen: how many there are, what they declare as their base models, and why that is not proof.',
    // A search is a view of the ledger, not a page of its own. Plain pages are each
    // their own canonical page, so the deeper ones can be crawled.
    canonical: searching || page === 1 ? `${ORIGIN}/not-qwen/` : `${ORIGIN}/not-qwen/?page=${page}`,
    noindex: searching,
    body,
  });
}

/** A shields-style badge: "Is it Qwen? | Yes". */
export function badgeSvg() {
  const label = 'Is it Qwen?';
  const value = 'Yes';
  const width = (text) => Math.round(text.length * 6.6 + 12);
  const lw = width(label);
  const vw = width(value);
  const h = 20;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + vw}" height="${h}" role="img" aria-label="${label} ${value}">
<title>${label} ${value}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${lw + vw}" height="${h}" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)">
<rect width="${lw}" height="${h}" fill="#15120f"/>
<rect x="${lw}" width="${vw}" height="${h}" fill="#d02a1f"/>
<rect width="${lw + vw}" height="${h}" fill="url(#s)"/>
</g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${lw / 2}" y="15" fill="#000" fill-opacity=".3">${label}</text><text x="${lw / 2}" y="14">${label}</text>
<text x="${lw + vw / 2}" y="15" fill="#000" fill-opacity=".3">${value}</text><text x="${lw + vw / 2}" y="14">${value}</text>
</g>
</svg>
`;
}
