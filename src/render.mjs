// Server-rendered pages: a model, the archive, the base-model hubs, the badge.
// All text that comes from Hugging Face goes through `esc` or `code`.
import { RELATION_PHRASES, TIER_LABELS } from '../site/js/classify.js';
import { ABOUT, FAQ, METHOD } from './content.mjs';
import { baseSlug } from './util.mjs';

const ORIGIN = 'https://isitqwen.com';
// Google Tag Manager, as high in the head as it goes.
const TAG_MANAGER = `<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-W5WRGHGS"></script>
<script src="/js/gtag.js"></script>`;
const NAV = [
  ['/#feed', 'Latest', 'latest'],
  ['/models/', 'Archive', 'archive'],
  ['/qwen/', 'Official', 'official'],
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

/** A pre-filled message about one verdict, for the page that shows it. */
const reportHref = (id) =>
  `mailto:dev@isitqwen.com?subject=${encodeURIComponent(`Verdict for ${id}`)}&body=${encodeURIComponent(`The verdict for ${id} looks wrong. What I see instead: `)}`;

const numberFormat = new Intl.NumberFormat('en');
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });
const shortDateFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const num = (n) => numberFormat.format(n);
const formatDate = (iso) => dateFormat.format(new Date(iso));
const shortDate = (date) => shortDateFormat.format(new Date(`${date}T00:00:00Z`));

/** A model id as a link to Hugging Face; anything else stays plain text. */
/** A model id as a link. A Qwen base has a page of its own; anything else points at Hugging Face. */
const refLink = (ref) => {
  if (!looksLikeId(ref)) return esc(ref);
  const own = ref.startsWith('Qwen/');
  const href = own ? `/base-model/qwen/${baseSlug(ref)}/` : hfUrl(ref);
  return `<a href="${esc(href)}"${own ? '' : ' rel="noopener"'}>${esc(ref)}</a>`;
};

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

/** The path to a page, for the line under its title in a search result. */
const breadcrumbList = (items) =>
  JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: /^https?:/.test(path) ? path : `${ORIGIN}${path}`,
    })),
  });

/** The site and who runs it, on every page, under ids the other nodes can point at. */
const SITE_NODES = JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${ORIGIN}/#website`,
      url: `${ORIGIN}/`,
      name: 'Is It Qwen?',
      description: 'Every new model release on Hugging Face, checked for Qwen.',
      inLanguage: 'en',
      publisher: { '@id': `${ORIGIN}/#organization` },
      potentialAction: {
        '@type': 'SearchAction',
        target: `${ORIGIN}/?check={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@type': 'Organization',
      '@id': `${ORIGIN}/#organization`,
      name: 'Is It Qwen?',
      url: `${ORIGIN}/`,
      email: 'dev@isitqwen.com',
      sameAs: ['https://github.com/zbrdc/isitqwen.com'],
    },
  ],
}).replace(/</g, '\\u003c');

export function layout({
  title,
  description,
  canonical,
  active = '',
  body,
  jsonLd = '',
  noindex = false,
  ogType = 'article',
  head = '',
  breadcrumbs = [],
  image = 'https://isitqwen.com/og.png',
  imageAlt = 'Is It Qwen? Yes. A satire, but the evidence is real.',
}) {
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
${noindex ? '<meta name="robots" content="noindex, follow">\n' : '<meta name="robots" content="index, follow, max-image-preview:large">\n'}<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="Is It Qwen?">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f4f1ea">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="Is It Qwen?" href="/feed.xml">
<link rel="alternate" type="application/feed+json" title="Is It Qwen?" href="/feed.json">
<link rel="stylesheet" href="/css/styles.css">
${head}
${jsonLd ? `<script type="application/ld+json">${jsonLd.replace(/</g, '\\u003c')}</script>\n` : ''}${breadcrumbs.length > 1 ? `<script type="application/ld+json">${breadcrumbList(breadcrumbs).replace(/</g, '\\u003c')}</script>\n` : ''}<script type="application/ld+json">${SITE_NODES}</script>
</head>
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
<p><a href="/qwen/">Official releases</a> &middot; <a href="/models/">Archive</a> &middot; <a href="/releases/">By day</a> &middot; <a href="/qwendex/">The Qwendex</a> &middot; <a href="/not-qwen/">Models that are not Qwen</a> &middot; <a href="/about/">Contact</a> &middot; <a href="/llms.txt">For AI assistants</a> &middot; <a href="https://github.com/zbrdc/isitqwen.com" rel="noopener">Source</a></p>
<p><a href="/feed.xml">RSS</a> &middot; <a href="/feed.json">JSON Feed</a> &middot; <a href="/sitemaps.xml">Sitemap</a></p>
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
        image: `${ORIGIN}/og.png`,
        about: { '@type': 'Organization', '@id': 'https://huggingface.co/Qwen', name: 'Qwen', url: 'https://huggingface.co/Qwen' },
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
  const badgeHtml = `<a href="${url}"><img src="${ORIGIN}/badge/${encodeId(release.id)}.svg" alt="Is it Qwen? Yes"></a>`;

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
<p class="muted">Every verdict is reached the same way, and the evidence is ranked: <a href="/methodology/">how a verdict is reached</a>.</p>
<p class="muted">This verdict looks wrong? <a href="${esc(reportHref(release.id))}">Report it</a>.</p>

<h2>Facts</h2>
<dl class="facts">
<dt>Model</dt><dd><a href="${esc(hfUrl(release.id))}" rel="noopener">${esc(release.id)}</a></dd>
<dt>Publisher</dt><dd><a href="${esc(hfUrl(org))}" rel="noopener">${esc(org)}</a></dd>
<dt>Released</dt><dd><time datetime="${esc(release.t)}">${esc(formatDate(release.t))}</time></dd>
${release.task ? `<dt>Task</dt><dd>${esc(release.task.replace(/-/g, ' '))}</dd>\n` : ''}<dt>Checked</dt><dd><time datetime="${esc(checked)}">${esc(formatDate(checked))}</time></dd>
<dt>That day</dt><dd><a href="/releases/${esc(release.t.slice(0, 10))}/">Every Qwen release on ${esc(formatDate(release.t))}</a></dd>
</dl>

<h2>Related models</h2>
${relatedHtml}

${nameOnly ? '<h2>Badge</h2>\n<p class="muted">There is no badge for a name-only match: a badge would claim more than the evidence does.</p>' : `<h2>Badge</h2>
<p>Put the verdict on the model card. The badge links back to this page, where the evidence is.</p>
<p class="badge-preview"><img src="/badge/${esc(encodeId(release.id))}.svg" alt="Is it Qwen? Yes"></p>
<p>Markdown, for a model card:</p>
<pre class="embed"><code>${esc(badge)}</code></pre>
<p>HTML:</p>
<pre class="embed"><code>${esc(badgeHtml)}</code></pre>`}
</article>`;

  // A name-only match is a page you can read, not one search engines should rank.
  return layout({
    title: `${title} | Is It Qwen?`,
    description,
    canonical: url,
    active: 'archive',
    body,
    jsonLd,
    noindex: nameOnly,
    image: `${ORIGIN}/og/${encodeId(release.id)}.png`,
    imageAlt: `${title} ${summary(release)}`,
  });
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
    breadcrumbs: [['Is It Qwen?', '/'], ['Qwen releases', '/models/'], ['What the rest of Hugging Face is built on', '/models/?view=rest']],
  });
}

export function archivePage({ result, page, perPage, params, view = 'releases', rest = null, days = [], officialCount = 0, suggestions = [] }) {
  if (view === 'rest') return restPage(rest);
  const { releases, total, windowed } = result;
  const shown = releases.length;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const filters = [
    params.q && ['Search', params.q],
    params.base && ['Base model', params.base],
    params.org && ['Publisher', params.org],
    params.tier && ['Evidence', TIER_LABELS[params.tier] || params.tier],
    params.task && ['Task', params.task],
  ].filter(Boolean);

  const filtered = filters.length > 0;
  // A list narrowed to one base model or one publisher can be followed.
  const feed = params.base ? `base=${encodeURIComponent(params.base)}` : params.org ? `org=${encodeURIComponent(params.org)}` : '';
  const dayTable =
    !filtered && page === 1 && days.length
      ? `<h2>By day</h2>\n${dataTable(['Day', 'Qwen releases'], days.map((day) => [`<a href="/releases/${esc(day.date)}/">${esc(formatDate(day.date))}</a>`, num(day.count)]))}\n<p class="more"><a href="/releases/">Every day of the archive</a></p>`
      : '';
  const itemList = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Qwen releases',
    url: `${ORIGIN}/models/`,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    about: { '@id': `${ORIGIN}/#organization` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: total,
      itemListElement: releases.map((release, index) => ({ '@type': 'ListItem', position: index + 1, url: ORIGIN + modelPath(release.id), name: release.id })),
    },
  });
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
<h1>Qwen releases</h1>
<p class="muted">${num(total)} ${windowed ? 'matching releases in the last 30 days' : 'releases labelled Qwen, newest first'}.${!filtered && officialCount ? ` Including <a href="/qwen/">${num(officialCount)} from the Qwen organisation itself</a>.` : ''}</p>
</div>
<form class="check-form" action="/models/" method="get" role="search">
<label class="visually-hidden" for="q">Search model ids</label>
<input id="q" name="q" type="search" value="${esc(params.q || '')}" placeholder="Search model ids" autocomplete="off">
${params.base ? `<input type="hidden" name="base" value="${esc(params.base)}">` : ''}
<button type="submit" class="button button-primary">Search</button>
</form>
${filters.length ? `<p class="filters-note">${filters.map(([label, value]) => `${esc(label)}: <strong>${esc(value)}</strong>`).join(' &middot; ')} &middot; <a href="/models/">clear</a>${feed ? ` &middot; <a href="/feed.xml?${feed}">follow by RSS</a>` : ''}</p>` : ''}
${suggestions.length ? `<p class="more">Also: ${suggestions.map((s) => (s.kind === 'base' ? `<a href="/base-model/qwen/${esc(s.slug)}/">${num(s.count)} fine-tunes of ${esc(s.id)}</a>` : `<a href="/models/?org=${encodeURIComponent(s.id)}">${num(s.count)} releases by ${esc(s.id)}</a>`)).join(' &middot; ')}</p>` : ''}
${shown ? `<ol class="feed">\n${releases.map(releaseRow).join('\n')}\n</ol>` : '<p class="muted">Nothing matches.</p>'}
${pager}
${dayTable}
</section>`;

  return layout({
    title: 'Archive of Qwen releases | Is It Qwen?',
    description: `Every model release labelled Qwen, newest first${officialCount ? `, including the Qwen organisation’s own releases` : ''}.`,
    // A search or a filter is a view of the archive, not a page of its own. Plain
    // pages are each their own canonical page, so the deeper ones can be crawled.
    canonical: filtered ? `${ORIGIN}/models/` : page > 1 ? `${ORIGIN}/models/?page=${page}` : `${ORIGIN}/models/`,
    noindex: filtered,
    active: 'archive',
    body,
    jsonLd: filtered ? '' : itemList,
    ogType: 'website',
    breadcrumbs: filtered ? [] : [['Is It Qwen?', '/'], ['Qwen releases', '/models/']],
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

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Qwen fine-tunes',
    url: `${ORIGIN}/base-model/qwen/`,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: bases.length,
      itemListElement: bases.slice(0, 250).map((base, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${ORIGIN}/base-model/qwen/${base.slug}/`,
        name: base.id,
      })),
    },
  });

  return layout({
    title: 'Qwen fine-tunes: models based on Qwen | Is It Qwen?',
    description: `The Qwen base models behind ${num(total)} new releases, and the models fine-tuned, merged, adapted or quantized from them.`,
    canonical: `${ORIGIN}/base-model/qwen/`,
    active: 'archive',
    body,
    jsonLd,
    ogType: 'website',
    breadcrumbs: [['Is It Qwen?', '/'], ['Qwen fine-tunes', '/base-model/qwen/']],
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
<p class="more"><a href="/models/?base=${encodeURIComponent(base.id)}">Browse the archive filtered by this base</a> &middot; <a href="/feed.xml?base=${encodeURIComponent(base.id)}">RSS feed of new ${esc(name)} fine-tunes</a></p>
</section>`;

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${name} fine-tunes`,
    url: `${ORIGIN}/base-model/qwen/${base.slug}/`,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: base.count,
      itemListElement: result.releases.map((release, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: ORIGIN + modelPath(release.id),
        name: release.id,
      })),
    },
  });

  return layout({
    title: `${name} fine-tunes | Is It Qwen?`,
    description: `${num(base.count)} models based on ${base.id}, with the evidence for each.`,
    canonical: `${ORIGIN}/base-model/qwen/${base.slug}/`,
    active: 'archive',
    body,
    head: `<link rel="alternate" type="application/rss+xml" title="${esc(name)} fine-tunes" href="/feed.xml?base=${encodeURIComponent(base.id)}">`,
    jsonLd,
    ogType: 'website',
    breadcrumbs: [['Is It Qwen?', '/'], ['Qwen fine-tunes', '/base-model/qwen/'], [`${name} fine-tunes`, `/base-model/qwen/${base.slug}/`]],
  });
}

/** A model checked on demand that showed nothing: an answer, not a page to index. */
export function noEvidencePage({ id, model, checkedAt }) {
  const [org, name] = id.split('/');
  const url = `${ORIGIN}/model/${encodeId(id)}`;
  const bases = model?.bases ?? [];
  const what = bases.length
    ? `It declares ${bases.map((base) => refLink(base.id)).join(' and ')} as its base model, and neither that nor any config file names a Qwen architecture.`
    : 'No base model is declared, and no config file names a Qwen architecture.';
  const body = `<article class="section model">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span><a href="/models/">Archive</a></span><span>${esc(org)}</span></nav>
<p class="eyebrow">${esc(org)}</p>
<h1>Is ${esc(name)} a Qwen model?</h1>
<p class="verdict"><span class="stamp stamp--no">No evidence</span><span class="verdict-text">No evidence found.</span></p>
<p class="lede">Nothing in the repository of ${esc(id)} points to Qwen. ${what} That is not proof that it is not Qwen: a model can be a Qwen fine-tune and say nothing about it.</p>
<h2>Facts</h2>
<dl class="facts">
<dt>Model</dt><dd><a href="${esc(hfUrl(id))}" rel="noopener">${esc(id)}</a></dd>
<dt>Publisher</dt><dd><a href="${esc(hfUrl(org))}" rel="noopener">${esc(org)}</a></dd>
${model?.createdAt ? `<dt>Released</dt><dd><time datetime="${esc(model.createdAt)}">${esc(formatDate(model.createdAt))}</time></dd>\n` : ''}<dt>Checked</dt><dd><time datetime="${esc(checkedAt)}">${esc(formatDate(checkedAt))}</time></dd>
</dl>
<h2>What &ldquo;no evidence found&rdquo; means</h2>
<p>It means exactly that, and nothing more. The base model can be left out of the model card, and a config file can be rewritten or missing. The <a href="/methodology/">method</a> describes every kind of evidence and its limits, and the <a href="/not-qwen/">other side of the ledger</a> counts the uploads that showed none.</p>
<p class="muted">This verdict looks wrong? <a href="${esc(reportHref(id))}">Report it</a>.</p>
<p class="more"><a href="/models/">Browse the archive of Qwen releases</a> &middot; <a href="/releases/">Qwen releases by day</a></p>
</article>`;
  return layout({
    title: `Is ${name} a Qwen model? No evidence found.`,
    description: `Nothing in the repository of ${id} points to Qwen: no Qwen base model is declared, and no config file names a Qwen architecture.`,
    canonical: url,
    active: 'archive',
    body,
    noindex: true,
    image: `${ORIGIN}/og/${encodeId(id)}.png`,
    imageAlt: `Is ${name} a Qwen model? No evidence found.`,
  });
}

export function notFoundPage({ title, message, checkId }) {
  const body = `<section class="section prose">
<h1>${esc(title)}</h1>
<p class="lede">${esc(message)}</p>
<p>${checkId ? `<a href="/?check=${encodeURIComponent(checkId)}">Check this model now</a>, or <a href="/models/">browse the archive</a>.` : '<a href="/models/">Browse the archive</a>.'}</p>
</section>`;
  // A page about one model previews that model's card, which never claims "Yes."
  return layout({
    title: `${title} | Is It Qwen?`,
    description: message,
    canonical: `${ORIGIN}/`,
    noindex: true,
    body,
    image: checkId ? `${ORIGIN}/og/${encodeId(checkId)}.png` : undefined,
    imageAlt: checkId ? `Is ${checkId.split('/')[1] || checkId} a Qwen model? No verdict yet.` : undefined,
  });
}

/* The home page, the day pages, and the two prose pages. Everything a visitor
   or a crawler reads is in the HTML: the scripts only take over from there. */

const monthFormat = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = (month) => monthFormat.format(new Date(`${month}-01T00:00:00Z`));

/** A share as text, or a dash when there is nothing to divide by. */
const ratio = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : '–');

/** The bars and counts the home page draws, in the markup app.js expects to find. */
function rankedList(rows, label, max = 10) {
  if (!rows?.length) return '<li class="muted">Nothing yet.</li>';
  const top = rows[0][1] || 1;
  return rows
    .slice(0, max)
    .map(
      ([key, count]) =>
        `<li><span class="name">${label(key)}</span><span class="count">${num(count)}</span><span class="meter" aria-hidden="true"><span style="width:${Math.round((100 * count) / top)}%"></span></span></li>`,
    )
    .join('\n');
}

/** Text without markup, for structured data. */
const ENTITIES = { '&ldquo;': '“', '&rdquo;': '”', '&rsquo;': '’', '&lt;': '<', '&gt;': '>', '&amp;': '&', '&middot;': '·' };
const plainText = (html) =>
  String(html)
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:ldquo|rdquo|rsquo|lt|gt|amp|middot);/g, (entity) => ENTITIES[entity])
    .replace(/\s+/g, ' ')
    .trim();

export function homePage({ latest, stats, rest = null, view = 'qwen', officialNewest = null, checkId = null }) {
  const releases = latest?.releases ?? [];
  const archiveTotal = latest?.total ?? 0;
  const today = stats?.today ?? { date: null, models: 0, qwen: 0 };
  const total = stats?.total ?? { models: 0, qwen: 0 };
  const last24h = stats?.last24h ?? { models: 0, qwen: 0 };
  const week = stats?.week ?? { models: 0, qwen: 0, topBases: [], topOrgs: [], tiers: [] };
  const days = (stats?.days ?? []).slice(-30);
  const since = stats?.trackingSince ?? null;
  const share = today.models ? Math.round((100 * today.qwen) / today.models) : null;
  const newest = releases[0] ?? null;
  const isRest = view === 'rest' && Boolean(rest);

  const note = [
    `Last 24 hours: ${ratio(last24h.qwen, last24h.models)}`,
    `Since ${since ? shortDate(since.slice(0, 10)) : 'the start'}: ${num(total.qwen)} of ${num(total.models)} (${ratio(total.qwen, total.models)})`,
  ].join('\n');
  const latestLine = newest
    ? `<span class="label">Latest</span><a href="${esc(modelPath(newest.id))}">${esc(newest.id)}</a>, ${esc(formatDate(newest.t))}: ${evidenceHtml(newest.ev[0])}.`
    : '<span class="label">Latest</span>Nothing recorded yet.';
  const chartBars = days
    .map((day) => {
      const value = day.models ? Math.round((100 * day.qwen) / day.models) : 0;
      const label = `${day.date}: ${num(day.qwen)} of ${num(day.models)} new models were Qwen (${value}%)`;
      return `<span class="bar" style="height:${Math.max(value, 1)}%" title="${esc(label)}"></span>`;
    })
    .join('\n');
  const chartLabel = days.length
    ? `Daily share of new models that were Qwen, ${days.length} day${days.length === 1 ? '' : 's'}. Latest: ${ratio(days.at(-1).qwen, days.at(-1).models)} on ${days.at(-1).date}.`
    : 'Daily share of new models that were Qwen.';
  const restRows = (rest?.bases ?? []).slice(0, 25).map((base) => [base.id, base.count]);
  const restHtml = `<p class="muted" id="rest-count">${
    rest?.bases?.length
      ? `${num(rest.bases.length)} base models, named by ${num(rest.declared ?? 0)} uploads with no Qwen evidence${rest.since ? ` since ${esc(formatDate(rest.since))}` : ''}.`
      : 'No base models have been counted yet.'
  }</p>
<ol class="ranked" id="rest-list">${rankedList(restRows, refLink)}</ol>
<p class="more"><a href="/models/?view=rest" id="rest-all">See all base models</a> &middot; <a href="/not-qwen/">See the uploads with no Qwen evidence</a></p>`;

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${ORIGIN}/#latest`,
    name: 'Latest Qwen releases',
    url: `${ORIGIN}/`,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    about: { '@id': `${ORIGIN}/#organization` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: archiveTotal,
      itemListElement: releases.map((release, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: ORIGIN + modelPath(release.id),
        name: release.id,
      })),
    },
  });

  const body = `<section class="hero">
<div class="hero-main">
<h1>Is it Qwen?</h1>
<p class="answer">Yes.</p>
</div>
<aside class="hero-index" aria-labelledby="index-label">
<h2 class="eyebrow" id="index-label">The Qwendex</h2>
<p class="index-figure" id="index-share">${share === null ? '&ndash;' : `${share}%`}</p>
<p class="index-text" id="index-text">${today.models ? `${num(today.qwen)} of ${num(today.models)} new models on Hugging Face today were Qwen.` : 'No models recorded yet today.'}</p>
<p class="index-bar" aria-hidden="true"><span id="index-fill" style="width:${share ?? 0}%"></span></p>
<p class="index-note" id="index-note">${esc(note)}</p>
<p class="index-more"><a href="/qwendex/">Read the monthly Qwendex</a></p>
</aside>
<p class="latest" id="latest">${latestLine}</p>
${officialNewest ? `<p class="latest" id="official-latest"><span class="label">From the Qwen team</span><a href="${esc(modelPath(officialNewest.id))}">${esc(officialNewest.id)}</a>, ${esc(formatDate(officialNewest.t))}. <a href="/qwen/">Every official release</a></p>` : ''}
</section>

<section class="section" id="check" aria-labelledby="check-title">
<div class="section-head">
<h2 id="check-title">Check a model</h2>
<p class="muted">Any public model on Hugging Face: its address, its id, or a word from its name.</p>
</div>
<form class="check-form" id="check-form" role="search">
<label class="visually-hidden" for="check-input">Model address, id, or name</label>
<input id="check-input" name="q" type="search" autocomplete="off" spellcheck="false" placeholder="https://huggingface.co/unsloth/Qwen3-8B, or just hermes">
<button type="submit" class="button button-primary">Check</button>
</form>
<div class="check-result" id="check-result" role="status" aria-live="polite"></div>
<p class="muted" id="recent" hidden></p>
<p class="muted">To check from anywhere, add a search engine for this site with the address ${code('https://isitqwen.com/?check=%s')}: its keyword plus any model address or id, typed in the address bar, opens the verdict here.</p>
</section>

<section class="section" id="feed" aria-labelledby="feed-title">
<div class="section-head">
<h2 id="feed-title">${isRest ? 'What the rest of Hugging Face is built on' : 'Latest Qwen releases'}</h2>
<p class="muted" id="feed-count"${isRest ? ' hidden' : ''}>${releases.length ? `${num(releases.length)} of ${num(archiveTotal)} shown, newest first` : 'No releases recorded yet.'}</p>
</div>
<p class="lede">${num(archiveTotal)} releases archived${since ? ` since ${esc(formatDate(since))}` : ''}, each with the evidence that decided it.</p>
<div class="views" id="feed-views" role="group" aria-label="What to show">
<button type="button" class="view" data-view="qwen" aria-pressed="${!isRest}">Qwen releases</button>
<button type="button" class="view" data-view="rest" aria-pressed="${isRest}">What the rest of Hugging Face is built on</button>
</div>
<div class="filters" id="filters" role="group" aria-label="Filter the feed"${isRest ? ' hidden' : ''}></div>
<ol class="feed" id="feed-list"${isRest ? ' hidden' : ''}>
${releases.map(releaseRow).join('\n')}
</ol>
<div id="rest"${isRest ? '' : ' hidden'}>
${isRest ? restHtml : '<p class="muted" id="rest-count"></p>\n<ol class="ranked" id="rest-list"></ol>\n<p class="more"><a href="/models/?view=rest" id="rest-all">See all base models</a> &middot; <a href="/not-qwen/">See the uploads with no Qwen evidence</a></p>'}
</div>
<div class="feed-foot"${isRest ? ' hidden' : ''}>
<button type="button" class="button" id="load-more">Load older releases</button>
<a href="/models/">Browse the full archive</a>
<p class="muted" id="feed-end" hidden></p>
</div>
</section>

<section class="section" id="numbers" aria-labelledby="numbers-title">
<div class="section-head">
<h2 id="numbers-title">Numbers</h2>
<p class="muted" id="numbers-note">Last seven days: ${num(week.qwen)} of ${num(week.models)} new models were Qwen (${ratio(week.qwen, week.models)}).</p>
</div>
<div class="numbers-grid">
<figure class="panel panel-wide">
<figcaption>Share of new models that were Qwen, by day</figcaption>
<div class="chart" id="chart" role="img" aria-label="${esc(chartLabel)}">${chartBars}</div>
<div class="chart-axis" aria-hidden="true"><span id="chart-from">${days.length ? esc(shortDate(days[0].date)) : ''}</span><span id="chart-to">${days.length ? esc(shortDate(days.at(-1).date)) : ''}</span></div>
</figure>
<figure class="panel">
<figcaption>Most fine-tuned Qwen bases this week</figcaption>
<ol class="ranked" id="top-bases">${rankedList(week.topBases, refLink)}</ol>
</figure>
<figure class="panel">
<figcaption>Who released the most Qwen this week</figcaption>
<ol class="ranked" id="top-orgs">${rankedList(week.topOrgs, (org) => `<a href="https://huggingface.co/${encodeURIComponent(org)}" rel="noopener">${esc(org)}</a>`)}</ol>
</figure>
<figure class="panel">
<figcaption>How we know</figcaption>
<ol class="ranked" id="tiers">${rankedList(week.tiers, (tier) => esc(TIER_LABELS[tier] || tier))}</ol>
</figure>
</div>
<p class="more"><a href="/models/?view=rest">What the rest of Hugging Face is built on</a></p>
</section>

`;

  return layout({
    title: 'Is It Qwen? Yes. Every new Qwen release, checked.',
    description:
      'Every new model release on Hugging Face, checked for Qwen. See the latest Qwen releases, check any model, and read the evidence behind every verdict.',
    canonical: `${ORIGIN}/`,
    body,
    jsonLd,
    ogType: 'website',
    noindex: isRest,
    image: checkId ? `${ORIGIN}/og/${encodeId(checkId)}.png` : undefined,
    imageAlt: checkId ? `Is ${checkId} a Qwen model?` : undefined,
    head: `<link rel="preload" href="/fonts/big-shoulders-display-900.woff2" as="font" type="font/woff2" crossorigin>
<script type="module" src="/js/app.js"></script>`,
  });
}

export function releasesIndexPage({ days, stats = null, trackingSince = null, officialSince = null }) {
  const counted = new Map((stats?.days ?? []).map((day) => [day.date, day]));
  const months = new Map();
  for (const day of days) {
    const month = day.date.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(day);
  }
  const sections = [...months]
    .map(([month, list]) => {
      const rows = list.map((day) => {
        const thatDay = counted.get(day.date);
        return [
          `<a href="/releases/${esc(day.date)}/"><time datetime="${esc(day.date)}">${esc(formatDate(day.date))}</time></a>`,
          num(day.count),
          thatDay?.models ? ratio(thatDay.qwen, thatDay.models) : '&ndash;',
        ];
      });
      return `<h2>${esc(monthName(month))}</h2>\n${dataTable(['Day', 'Qwen releases', 'Share of that day&rsquo;s uploads'], rows)}`;
    })
    .join('\n');

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Qwen releases by day',
    url: `${ORIGIN}/releases/`,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: days.length,
      itemListElement: days.slice(0, 250).map((day, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${ORIGIN}/releases/${day.date}/`,
        name: `Qwen releases on ${formatDate(day.date)}`,
      })),
    },
  });

  const body = `<section class="section">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>Qwen releases by day</span></nav>
<h1>Qwen releases by day</h1>
<p class="lede">Every day of the archive, with the number of releases labelled Qwen and the share of that day&rsquo;s Hugging Face uploads that were Qwen.${trackingSince ? ` Tracking began on ${esc(formatDate(trackingSince))}.` : ''}${officialSince && trackingSince && officialSince < trackingSince ? ' Days before tracking began hold only the Qwen organisation&rsquo;s own releases.' : ''}</p>
${sections}
<p class="more"><a href="/models/">Browse the whole archive</a> &middot; <a href="/qwen/">Official Qwen releases</a> &middot; <a href="/qwendex/">The Qwendex</a> &middot; <a href="/methodology/">How a verdict is reached</a> &middot; <a href="/feed.xml">RSS</a> &middot; <a href="/feed.json">JSON Feed</a></p>
</section>`;

  return layout({
    title: 'Qwen releases by day | Is It Qwen?',
    description:
      'Every day of the Qwen release archive: how many releases were labelled Qwen, and what share of that day’s Hugging Face uploads they were.',
    canonical: `${ORIGIN}/releases/`,
    active: 'archive',
    body,
    jsonLd,
    ogType: 'website',
    breadcrumbs: [['Is It Qwen?', '/'], ['Qwen releases by day', '/releases/']],
  });
}

/** Every model the Qwen organisation itself has published, newest first, by year. */
export function officialPage({ releases }) {
  const total = releases.length;
  const first = releases.at(-1)?.t ?? null;
  const years = new Map();
  for (const release of releases) {
    const year = release.t.slice(0, 4);
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(release);
  }
  const sections = [...years]
    .map(([year, list]) => `<h2>${esc(year)}</h2>\n<ol class="feed">\n${list.map(releaseRow).join('\n')}\n</ol>`)
    .join('\n');
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Official Qwen releases',
    url: `${ORIGIN}/qwen/`,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    about: { '@id': `${ORIGIN}/#organization` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: total,
      itemListElement: releases.slice(0, 250).map((release, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: ORIGIN + modelPath(release.id),
        name: release.id,
      })),
    },
  });
  const body = `<section class="section">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>Official Qwen releases</span></nav>
<div class="section-head">
<h1>Official Qwen releases</h1>
<p class="muted">${num(total)} ${total === 1 ? 'release' : 'releases'} from the Qwen organisation${first ? `, ${esc(formatDate(first))} to ${esc(formatDate(releases[0].t))}` : ''}.</p>
</div>
<p class="lede">Every model the Qwen organisation has published on Hugging Face, newest first.${total ? ` The newest is <a href="${esc(modelPath(releases[0].id))}">${esc(releases[0].id)}</a>, released ${esc(formatDate(releases[0].t))}.` : ''} These are the releases everything else in the archive is built on: the fine-tunes, merges, adapters and quantisations of them.</p>
<p>A release is listed here because the Qwen organisation published it, which is the strongest evidence there is. The <a href="/methodology/">method</a> explains how the rest of the archive is judged, and <a href="/qwendex/">the Qwendex</a> measures the uploads built on these models.</p>
${total ? sections : '<p class="muted">Nothing recorded yet.</p>'}
<p class="more"><a href="/models/">The archive</a> &middot; <a href="/releases/">Qwen releases by day</a> &middot; <a href="/methodology/">How a verdict is reached</a></p>
</section>`;
  return layout({
    title: 'Official Qwen releases: every model from the Qwen team | Is It Qwen?',
    description: total
      ? `Every model the Qwen organisation has released on Hugging Face, newest first: ${num(total)} releases, ${formatDate(first)} to ${formatDate(releases[0].t)}. The newest is ${releases[0].id}. Each with its date and the base model it declares.`
      : 'Every model the Qwen organisation has released on Hugging Face, newest first.',
    canonical: `${ORIGIN}/qwen/`,
    active: 'official',
    body,
    jsonLd,
    ogType: 'website',
    breadcrumbs: [['Is It Qwen?', '/'], ['Official Qwen releases', '/qwen/']],
  });
}

export function dayPage({ date, releases, total, page = 1, pages = 1, prev = null, next = null, statsDay = null, trackingSince = null, officialOnly = false }) {
  const url = `${ORIGIN}/releases/${date}/`;
  const share = statsDay?.models ? ratio(statsDay.qwen, statsDay.models) : null;
  const href = (target) => (target > 1 ? `/releases/${date}/?page=${target}` : `/releases/${date}/`);
  const pager =
    pages > 1
      ? `<nav class="pager" aria-label="Pagination">
${page > 1 ? `<a class="button" href="${href(page - 1)}">Newer</a>` : ''}
${page < pages ? `<a class="button" href="${href(page + 1)}">Older</a>` : ''}
</nav>`
      : '';
  const dayNav = `<nav class="pager" aria-label="Neighbouring days">
${next ? `<a class="button" href="/releases/${esc(next)}/">Newer day: ${esc(formatDate(next))}</a>` : ''}
${prev ? `<a class="button" href="/releases/${esc(prev)}/">Older day: ${esc(formatDate(prev))}</a>` : ''}
</nav>`;
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `Qwen releases on ${formatDate(date)}`,
    url,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    about: { '@id': `${ORIGIN}/#organization` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: total,
      itemListElement: releases.map((release, index) => ({
        '@type': 'ListItem',
        position: (page - 1) * releases.length + index + 1,
        url: ORIGIN + modelPath(release.id),
        name: release.id,
      })),
    },
  });

  const body = `<section class="section">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span><a href="/releases/">Qwen releases by day</a></span><span>${esc(formatDate(date))}</span></nav>
<div class="section-head">
<h1>Qwen releases on ${esc(formatDate(date))}</h1>
<p class="muted">${officialOnly ? `${num(total)} ${total === 1 ? 'release' : 'releases'} from the Qwen organisation` : `${num(total)} ${total === 1 ? 'release' : 'releases'} labelled Qwen${share ? `, ${share} of the ${num(statsDay.models)} uploads checked that day` : ''}`}.</p>
</div>
<p class="lede">${officialOnly ? `The Qwen organisation&rsquo;s own releases on ${esc(formatDate(date))}, newest first, each with the evidence that decided it. The hourly feed began on ${esc(formatDate(trackingSince))}, so no other uploads are recorded for this date.` : `Every model release on Hugging Face that carried evidence of being Qwen on ${esc(formatDate(date))}, newest first, each with the evidence that decided it.`}</p>
${releases.length ? `<ol class="feed">\n${releases.map(releaseRow).join('\n')}\n</ol>` : '<p class="muted">Nothing was recorded that day.</p>'}
${pager}
${dayNav}
<p class="more"><a href="/qwen/">Official Qwen releases</a> &middot; <a href="/releases/">Every day</a> &middot; <a href="/models/">The whole archive</a> &middot; <a href="/qwendex/">The Qwendex</a> &middot; <a href="/methodology/">How a verdict is reached</a></p>
</section>`;

  return layout({
    title: `Qwen releases on ${formatDate(date)} | Is It Qwen?`,
    description: officialOnly
      ? `The ${num(total)} releases from the Qwen organisation on ${formatDate(date)}, each with the evidence that decided it.`
      : `The ${num(total)} model releases labelled Qwen on ${formatDate(date)}, each with the evidence that decided it${share ? ', and the share of that day’s uploads that were Qwen' : ''}.`,
    canonical: page > 1 ? `${url}?page=${page}` : url,
    active: 'archive',
    body,
    jsonLd,
    ogType: 'website',
    breadcrumbs: [
      ['Is It Qwen?', '/'],
      ['Qwen releases by day', '/releases/'],
      [`Qwen releases on ${formatDate(date)}`, `/releases/${date}/`],
    ],
  });
}

export function aboutPage() {
  const sections = ABOUT.sections.map((section) => `<h2>${esc(section.heading)}</h2>\n${section.html}`).join('\n\n');
  const body = `<article class="section prose">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>About</span></nav>
<h1>${esc(ABOUT.title)}</h1>
<p class="lede">${esc(ABOUT.lede)}</p>
<p>Thousands of models are uploaded to Hugging Face every day, and a large share of them are
Qwen: fine-tunes, merges, adapters and quantisations of a small family of base models. This
site labels them as they appear, so that nobody has to read a model card to find out.</p>
${sections}
</article>`;
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    name: ABOUT.title,
    url: `${ORIGIN}/about/`,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    mainEntity: { '@id': `${ORIGIN}/#organization` },
  });
  return layout({
    title: ABOUT.title,
    description: ABOUT.description,
    canonical: `${ORIGIN}/about/`,
    active: 'about',
    body,
    jsonLd,
    ogType: 'website',
    breadcrumbs: [['Is It Qwen?', '/'], ['About', '/about/']],
  });
}

export function methodologyPage({ stats = null } = {}) {
  const figures = {
    share: stats?.total?.models ? `${((100 * stats.total.qwen) / stats.total.models).toFixed(1)}%` : '–',
    checked: num(stats?.total?.models ?? 0),
    since: stats?.trackingSince ? formatDate(stats.trackingSince) : 'the start of tracking',
  };
  const sections = METHOD.sections.map((section) => `<h2>${esc(section.heading)}</h2>\n${section.html}`).join('\n\n');
  const faq = FAQ.map((item) => `<h3>${esc(item.question)}</h3>\n<p>${fill(item.answer, figures)}</p>`).join('\n');
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: plainText(fill(item.answer, figures)) },
    })),
  });
  const body = `<article class="section prose">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>How to tell if a model is Qwen</span></nav>
<h1>${esc(METHOD.title)}</h1>
<p class="lede">${METHOD.lede}</p>
${sections}
<h2>Questions people ask</h2>
${faq}
</article>`;
  return layout({
    title: `${METHOD.title} | Is It Qwen?`,
    description: METHOD.description,
    canonical: `${ORIGIN}/methodology/`,
    active: 'method',
    body,
    jsonLd,
    ogType: 'website',
    breadcrumbs: [['Is It Qwen?', '/'], ['How to tell if a model is Qwen', '/methodology/']],
  });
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

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'The Qwendex',
    url: `${ORIGIN}/qwendex/`,
    isPartOf: { '@id': `${ORIGIN}/#website` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: issues.length,
      itemListElement: issues.map((issue, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${ORIGIN}/qwendex/${issue.month}/`,
        name: issue.title,
      })),
    },
  });

  return layout({
    title: 'The Qwendex | Is It Qwen?',
    description: 'The share of new Hugging Face uploads that are Qwen, with a monthly write-up of the evidence, the base models and the publishers behind it.',
    canonical: `${ORIGIN}/qwendex/`,
    body,
    jsonLd,
    ogType: 'website',
    breadcrumbs: [['Is It Qwen?', '/'], ['The Qwendex', '/qwendex/']],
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
<p class="lede">${esc(fill('Qwen was {share} of the {checked} uploads on Hugging Face between {since} and {through}.', figures))}</p>
${issue.note ? `<p class="issue-note">${esc(issue.note)}</p>\n` : ''}${sections}
<p class="more"><a href="/qwendex/">All issues</a> &middot; <a href="/models/">Browse the archive</a> &middot; <a href="/not-qwen/">Models that are not Qwen</a></p>
</article>`;

  return layout({
    title: `${issue.title} | Is It Qwen?`,
    description,
    canonical: url,
    body,
    jsonLd,
    breadcrumbs: [['Is It Qwen?', '/'], ['The Qwendex', '/qwendex/'], [issue.title, `/qwendex/${issue.month}/`]],
  });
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
    breadcrumbs: searching ? [] : [['Is It Qwen?', '/'], ['Models that are not Qwen', '/not-qwen/']],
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
