// Server-rendered pages: a model, the archive, the base-model hubs, the badge.
// All text that comes from Hugging Face goes through `esc` or `code`.
import { RELATION_PHRASES, TIER_LABELS } from '../site/js/classify.js';

const ORIGIN = 'https://isitqwen.com';
const NAV = [
  ['/#feed', 'Latest', 'latest'],
  ['/models/', 'Archive', 'archive'],
  ['/#check', 'Check', 'check'],
  ['/#numbers', 'Numbers', 'numbers'],
  ['/methodology/', 'Method', 'method'],
  ['/about/', 'About', 'about'],
];

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
const code = (text) => `<code>${esc(text)}</code>`;

const encodeId = (id) => id.split('/').map(encodeURIComponent).join('/');
const modelPath = (id) => `/model/${encodeId(id)}`;
const hfUrl = (id) => `https://huggingface.co/${encodeId(id)}`;
const looksLikeId = (value) => /^[^/\s]+\/[^/\s]+$/.test(value);
const hasPage = (release) => Boolean(release.tier) && release.tier !== 'name';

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
    return `${id} declares no base model, but its ${release.fp?.file || 'config.json'} names a Qwen architecture (${first.ref}).`;
  }
  return `${id} is labelled only because its name or a tag mentions Qwen, which is not enough evidence for a page of its own.`;
}

function evidenceRows(release) {
  const rows = [];
  const card = `${hfUrl(release.id)}/blob/main/README.md`;
  const blob = (file) => `<a href="${esc(`${hfUrl(release.id)}/blob/main/${file}`)}" rel="noopener">${esc(file)}</a>`;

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
  const nav = NAV.map(([href, label, key]) => `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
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
</footer>
</body>
</html>
`;
}

export function modelPage(release, related) {
  const [org, name] = release.id.split('/');
  const url = ORIGIN + modelPath(release.id);
  const lede = summary(release);
  const description = lede.length > 155 ? `${lede.slice(0, 152)}...` : lede;
  const title = `Is ${name} a Qwen fine-tune? Yes.`;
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
<h1>Is ${esc(name)} a Qwen fine-tune?</h1>
<p class="verdict"><span class="stamp stamp--big">Qwen</span><span class="verdict-text">Yes.</span></p>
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

<h2>Badge</h2>
<p>For a model card, to link back to this verdict:</p>
<pre class="embed"><code>${esc(badge)}</code></pre>
</article>`;

  return layout({ title: `${title} | Is It Qwen?`, description, canonical: url, active: 'archive', body, jsonLd });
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

export function archivePage({ result, page, perPage, params, trackingSince }) {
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

  const pager =
    page > 1 || (shown === perPage && (windowed || page < lastPage))
      ? `<nav class="pager" aria-label="Pagination">
${page > 1 ? `<a class="button" href="${esc(pageHref(params, page - 1))}">Newer</a>` : ''}
${page < lastPage || (windowed && shown === perPage) ? `<a class="button" href="${esc(pageHref(params, page + 1))}">Older</a>` : ''}
</nav>`
      : '';

  const body = `<section class="section">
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
    canonical: `${ORIGIN}/models/`,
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
