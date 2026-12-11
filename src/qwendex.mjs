// The Qwendex: a monthly write-up of the share of new Hugging Face uploads that
// are Qwen. The prose lives here; the numbers in {braces} are filled in when the
// page is rendered, so an issue keeps counting until its month ends.

export const ISSUES = [
  {
    month: '2026-12',
    number: 1,
    title: 'The Qwendex: December 2026',
    description:
      'Qwen was {share} of the {checked} models uploaded to Hugging Face in December 2026. This is what that number is made of.',
    published: '2026-12-11',
    note: 'Tracking began on 10 December 2026, so this first issue covers part of the month.',
    sections: [
      {
        heading: 'The number',
        chart: true,
        body: [
          'Between {since} and {through}, {checked} models were uploaded to Hugging Face and checked by this site. {qwen} of them, {share}, carry evidence that they are Qwen.',
          'The Qwendex counts uploads, not models and not downloads. A quantisation of a fine-tune of an adapter weighs the same here as a new base model, and a file nobody has downloaded weighs the same as a popular one.',
        ],
      },
      {
        heading: 'Where the evidence came from',
        table: 'tiers',
        body: [
          'Evidence is ranked, strongest first, and a release is counted under the strongest kind it has.',
          '{declared} releases declare a Qwen base model in their own model card. {lineage} more name a base that is not called Qwen but is itself built on one. {fingerprint} declare no base at all and were caught by their config file, which names a Qwen architecture.',
          'The other {nameOnly} rest on a name or a tag alone. They stay in the archive with that label and get a page that says so, but they are not offered to search engines and carry no badge: a name is a claim, not evidence.',
        ],
      },
      {
        heading: 'What they are built on',
        table: 'bases',
        body: [
          '{withBase} releases name a base model, and between them they name {bases} different ones. The most common was {topBase}, with {topBaseCount} releases. The five most common together account for {top5Share} of the month’s Qwen releases.',
        ],
      },
      {
        heading: 'What the rest of Hugging Face is built on',
        table: 'otherBases',
        body: [
          'The uploads that showed no evidence of Qwen name base models too. {otherWithBase} of them declare one that is not Qwen, and between them they name {otherBases} different ones. The most common was {otherTopBase}, with {otherTopBaseCount} uploads.',
        ],
      },
      {
        heading: 'What kind of release',
        table: 'relations',
        body: [
          'Most Qwen uploads are not new models. Of the releases that say what they are, {adapters} are adapters, {finetunes} are fine-tunes, {quantized} are quantisations and {merges} are merges.',
        ],
      },
      {
        heading: 'Who publishes them',
        table: 'publishers',
        body: [
          '{publishers} different accounts published the month’s Qwen releases, and {oneOff} of them published exactly one. It is a long tail of individuals and small labs rather than a handful of large ones.',
        ],
      },
      {
        heading: 'What the number does not say',
        body: [
          'It does not say how much Qwen is used, only how much of it is uploaded. And “no evidence found” is not proof that a model is not Qwen: a model can be a Qwen fine-tune and say nothing about it.',
          'The figures on this page are brought up to date every hour until the month ends.',
        ],
      },
    ],
  },
  {
    month: '2027-01',
    number: 2,
    title: 'The Qwendex: January 2027',
    description:
      'Qwen was {share} of the {checked} models uploaded to Hugging Face in January 2027. This is what that number is made of.',
    published: '2027-01-01',
    sections: [
      {
        heading: 'The number',
        chart: true,
        body: [
          'This is the first full month of tracking; the December issue covered only part of its month. Between {since} and {through}, {checked} models were uploaded to Hugging Face and checked by this site. {qwen} of them, {share}, carry evidence that they are Qwen.',
          'The Qwendex counts uploads, not models and not downloads. A quantisation of a fine-tune of an adapter weighs the same here as a new base model, and a file nobody has downloaded weighs the same as a popular one.',
        ],
      },
      {
        heading: 'Where the evidence came from',
        table: 'tiers',
        body: [
          'Evidence is ranked, strongest first, and a release is counted under the strongest kind it has.',
          '{declared} releases declare a Qwen base model in their own model card. {lineage} more name a base that is not called Qwen but is itself built on one. {fingerprint} declare no base at all and were caught by their config file, which names a Qwen architecture.',
          'The other {nameOnly} rest on a name or a tag alone. They stay in the archive with that label and get a page that says so, but they are not offered to search engines and carry no badge: a name is a claim, not evidence.',
        ],
      },
      {
        heading: 'What they are built on',
        table: 'bases',
        body: [
          '{withBase} releases name a base model, and between them they name {bases} different ones. The most common was {topBase}, with {topBaseCount} releases. The five most common together account for {top5Share} of the month’s Qwen releases.',
        ],
      },
      {
        heading: 'What the rest of Hugging Face is built on',
        table: 'otherBases',
        body: [
          'The uploads that showed no evidence of Qwen name base models too. {otherWithBase} of them declare one that is not Qwen, and between them they name {otherBases} different ones. The most common was {otherTopBase}, with {otherTopBaseCount} uploads.',
        ],
      },
      {
        heading: 'What kind of release',
        table: 'relations',
        body: [
          'Most Qwen uploads are not new models. Of the releases that say what they are, {adapters} are adapters, {finetunes} are fine-tunes, {quantized} are quantisations and {merges} are merges.',
        ],
      },
      {
        heading: 'Who publishes them',
        table: 'publishers',
        body: [
          '{publishers} different accounts published the month’s Qwen releases, and {oneOff} of them published exactly one. It is a long tail of individuals and small labs rather than a handful of large ones.',
        ],
      },
      {
        heading: 'What the number does not say',
        body: [
          'It does not say how much Qwen is used, only how much of it is uploaded. And “no evidence found” is not proof that a model is not Qwen: a model can be a Qwen fine-tune and say nothing about it.',
          'The figures on this page are brought up to date every hour until the month ends.',
        ],
      },
    ],
  },
];

/** The issues that have been published: one dated in the future is not listed or served. */
export const publishedIssues = (today = new Date().toISOString().slice(0, 10)) =>
  ISSUES.filter((issue) => issue.published <= today);
