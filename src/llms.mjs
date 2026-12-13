// The two files an AI assistant reads first: /llms.txt, a short guide to the
// site, and /llms-full.txt, the same plus the prose and the newest releases.
// Both are written by the build, so their figures never go stale.
import { describeEvidence, TIER_LABELS } from '../site/js/classify.js';
import { ABOUT, FAQ, METHOD } from './content.mjs';

const ORIGIN = 'https://isitqwen.com';
const num = (n) => new Intl.NumberFormat('en').format(n);
const pct = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : '–');
const longDate = (iso) => new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso));

const ENTITIES = { '&ldquo;': '“', '&rdquo;': '”', '&rsquo;': '’', '&lt;': '<', '&gt;': '>', '&amp;': '&', '&middot;': '·' };
/** The prose as plain text, for readers that do not render markup. */
const plain = (html) =>
  String(html)
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:ldquo|rdquo|rsquo|lt|gt|amp|middot);/g, (entity) => ENTITIES[entity])
    .replace(/\s+/g, ' ')
    .trim();

const factsBlock = (facts) => {
  const since = facts.trackingSince ? longDate(facts.trackingSince) : 'the start of tracking';
  return `## Key facts

- Tracking began: ${since}.
- Qwen releases archived: ${num(facts.releaseCount)}, across ${num(facts.dayCount)} day${facts.dayCount === 1 ? '' : 's'},
  including ${num(facts.officialCount)} published by the Qwen organisation itself${facts.officialSince ? ` back to ${longDate(facts.officialSince)}` : ''}.
- Share of uploads that were Qwen: ${pct(facts.qwen, facts.checked)} of ${num(facts.checked)} checked since tracking began. The Qwen organisation's own releases are archived but are not part of this share.
- Today: ${num(facts.today.qwen)} of ${num(facts.today.models)} uploads (${pct(facts.today.qwen, facts.today.models)}).
- Last seven days: ${num(facts.week.qwen)} of ${num(facts.week.models)} uploads (${pct(facts.week.qwen, facts.week.models)}).
- Most fine-tuned Qwen base this week: ${facts.topBases[0] ? `${facts.topBases[0][0]} (${num(facts.topBases[0][1])} releases)` : 'none yet'}.
- Updated: ${facts.generatedAt.slice(0, 10)}.`;
};

export function llmsText(facts) {
  return `# Is It Qwen?

> Every new model release on Hugging Face, checked for Qwen. Most of them are. isitqwen.com labels each release as Qwen, or not, and shows the evidence behind every verdict.

isitqwen.com is an independent, hourly-updated record of Qwen releases on Hugging Face: fine-tunes, merges, adapters and quantisations of Qwen base models, each with a page showing the evidence that decided it. It is a satire, but the evidence is real, and it is not affiliated with Qwen or Alibaba.

${factsBlock(facts)}

## The pages

- [Home: the latest Qwen releases](https://isitqwen.com/): the newest releases, the Qwendex figure and the numbers, updated hourly.
- [Official Qwen releases](https://isitqwen.com/qwen/): every model the Qwen organisation has published on Hugging Face, newest first.
- [Archive of every Qwen release](https://isitqwen.com/models/): all ${num(facts.releaseCount)} releases, searchable and filterable.
- [Qwen releases by day](https://isitqwen.com/releases/): every day of the archive, with counts and each day's Qwen share.
- [Qwen base models](https://isitqwen.com/base-model/qwen/): the base models new releases descend from, and what was built on each.
- [The Qwendex](https://isitqwen.com/qwendex/): the monthly write-up of the share of Hugging Face that is Qwen.
- [Models that are not Qwen](https://isitqwen.com/not-qwen/): the other side of the ledger, and what those uploads declare.
- [How to tell if a model is Qwen](https://isitqwen.com/methodology/): the evidence, ranked, and what "no evidence found" means.
- [About](https://isitqwen.com/about/): what this is, what it is not, and how to make contact.

## Checking a model

- \`https://isitqwen.com/model/<organisation>/<name>\` answers for any public model on Hugging Face, with the evidence behind the verdict. It is server-rendered, so it works without JavaScript and for models that are not in the archive yet.
- The checker on the home page runs the same classifier in a browser, against Hugging Face directly.
- A verdict can be cited as a badge: \`https://isitqwen.com/badge/<organisation>/<name>.svg\`.

## How a verdict is reached

Evidence is ranked, strongest first, and a release is labelled under the strongest tier it qualifies for:

1. **From the Qwen org**: published by the \`Qwen\` organisation on Hugging Face.
2. **Declared base**: the repository declares a Qwen base model (fine-tune, merge, adapter, quantisation).
3. **Qwen ancestry**: the declared base is not named Qwen, but its own base is, up to three generations back.
4. **Config fingerprint**: \`config.json\` names a Qwen architecture, or \`adapter_config.json\` names a Qwen base.
5. **Name or tag only**: nothing else; the name or a tag mentions Qwen.

"No evidence found" means exactly that. It is not proof that a model is not Qwen.

## Machine-readable

- [Sitemap index](https://isitqwen.com/sitemaps.xml): every page, in per-section and per-day files.
- [RSS](https://isitqwen.com/feed.xml) and [JSON Feed](https://isitqwen.com/feed.json): the newest Qwen releases.
- [Full text of this site](https://isitqwen.com/llms-full.txt): the prose and the newest releases as plain text.
- [Latest releases, JSON](https://isitqwen.com/data/latest.json): the newest 300 releases with their evidence.
- [Daily tallies, JSON](https://isitqwen.com/data/stats.json): uploads checked and the Qwen share, by day and hour.

## Using this data

- Verdicts are automated and evidence-based; every page links to the file its evidence came from.
- Name-only matches are labelled as such and are not offered to search engines.
- The archive of uploads begins when tracking began and cannot be backfilled; gaps in coverage are recorded rather than hidden.
- The Qwen organisation's own releases are the exception: they are listed back to its first model, and are not counted in the Qwendex.
- Source: [github.com/zbrdc/isitqwen.com](https://github.com/zbrdc/isitqwen.com), Apache-2.0. Contact: dev@isitqwen.com.
`;
}

export function llmsFullText(facts) {
  const releases = (facts.latest ?? [])
    .map((release) => {
      const tier = TIER_LABELS[release.tier] || release.tier;
      return `- [${release.id}](${ORIGIN}/model/${release.id.split('/').map(encodeURIComponent).join('/')}) - ${describeEvidence(release.ev[0])} (${tier}, ${longDate(release.t)})`;
    })
    .join('\n');
  const method = METHOD.sections.map((section) => `### ${section.heading}\n\n${plain(section.html)}`).join('\n\n');
  const about = ABOUT.sections.map((section) => `### ${section.heading}\n\n${plain(section.html)}`).join('\n\n');
  const faq = FAQ.map((item) => `**${item.question}**\n\n${plain(item.answer)}`).join('\n\n');

  return `# Is It Qwen?

> Every new model release on Hugging Face, checked for Qwen. Most of them are.

This is the full text of isitqwen.com, for readers that prefer one file. The site itself is at https://isitqwen.com/; the short guide is at https://isitqwen.com/llms.txt.

isitqwen.com is an independent, hourly-updated record of Qwen releases on Hugging Face: fine-tunes, merges, adapters and quantisations of Qwen base models, each with a page showing the evidence that decided it. It is a satire, but the evidence is real, and it is not affiliated with Qwen or Alibaba.

${factsBlock(facts)}

## The latest Qwen releases

${releases}

## ${METHOD.title}

${method}

## Questions people ask

${faq}

## ${ABOUT.title}

${about}

## Machine-readable

- Sitemap index: https://isitqwen.com/sitemaps.xml
- RSS: https://isitqwen.com/feed.xml
- JSON Feed: https://isitqwen.com/feed.json
- Latest releases, JSON: https://isitqwen.com/data/latest.json
- Daily tallies, JSON: https://isitqwen.com/data/stats.json
- Source: https://github.com/zbrdc/isitqwen.com (Apache-2.0). Contact: dev@isitqwen.com.
`;
}
