// The prose of the site, in one place. The pages render it as HTML, and
// /llms-full.txt renders the same words as plain text, so the two cannot drift.

export const ABOUT = {
  title: 'About Is It Qwen?',
  description:
    'Is It Qwen? is a satire with a spreadsheet behind it: what the verdicts mean, where the data comes from, and who this site is not affiliated with.',
  lede: 'Is It Qwen? is a satire with a spreadsheet behind it.',
  sections: [
    {
      heading: 'What the verdicts are',
      html: `<p>Automated, evidence-based, and linked to their sources. &ldquo;Qwen&rdquo; means the
        evidence in the model&rsquo;s own repository points to Qwen. &ldquo;No evidence found&rdquo;
        means exactly that, and nothing more. The <a href="/methodology/">methodology</a> describes
        every kind of evidence and its limits.</p>`,
    },
    {
      heading: 'Not affiliated',
      html: `<p>This site is not affiliated with, endorsed by, or connected to Qwen or Alibaba. The names
        of models and organisations belong to their owners and are used here only to identify the
        models being described.</p>`,
    },
    {
      heading: 'Data',
      html: `<p>Everything comes from the public <a href="https://huggingface.co/docs/hub/api">Hugging
        Face API</a>, read hourly. Nothing is submitted by model authors, and nothing is edited by
        hand.</p>`,
    },
    {
      heading: 'Contact',
      html: `<p><a href="mailto:dev@isitqwen.com">dev@isitqwen.com</a></p>`,
    },
    {
      heading: 'Source',
      html: `<p>The code that runs this site is public, under the Apache License 2.0:
        <a href="https://github.com/zbrdc/isitqwen.com" rel="noopener">github.com/zbrdc/isitqwen.com</a>.
        The verdicts are reached by the same classifier that is in the repository.</p>`,
    },
  ],
};

export const METHOD = {
  title: 'How to tell if a model is Qwen',
  description:
    'How to tell whether a model is a Qwen fine-tune, merge, adapter or quantisation: declared base models, Qwen ancestry, config fingerprints, and what “no evidence found” means.',
  lede: `A model is labelled Qwen when the evidence in its own repository says its
        weights come from a Qwen model. The evidence is ranked, and the rank is shown with every
        verdict.`,
  sections: [
    {
      heading: 'The evidence, strongest first',
      html: `<ol>
        <li><strong>From the Qwen org.</strong> The model is published by the <code>Qwen</code>
          organisation on Hugging Face.</li>
        <li><strong>Declared base.</strong> The repository declares a Qwen base model: a fine-tune,
          merge, adapter or quantisation of it. This is the author&rsquo;s own statement, read from
          the model card metadata.</li>
        <li><strong>Qwen ancestry.</strong> The declared base is not named Qwen, but its own base
          model is. The chain is followed up to three generations, so a fine-tune of a fine-tune of
          Qwen still counts.</li>
        <li><strong>Config fingerprint.</strong> <code>config.json</code> names a Qwen architecture
          such as <code>qwen3</code>, or <code>adapter_config.json</code> names a Qwen base. This
          catches models that declare nothing at all.</li>
        <li><strong>Name or tag only.</strong> Nothing else is available; the name or a tag
          mentions Qwen. This is the weakest tier and it can be wrong.</li>
      </ol>
      <p>A declared non-Qwen base is taken at its word. If a model says it is a fine-tune of Llama,
        a Qwen name alone does not override that. A config fingerprint does.</p>
      <p>Quantisations, adapters and merges all count. The question is where the weights come
        from, not how they were packaged.</p>`,
    },
    {
      heading: 'What &ldquo;no evidence found&rdquo; means',
      html: `<p>It means nothing in the repository points to Qwen. It does not mean the model is not
        Qwen. A model can be a Qwen fine-tune and leave no trace: the base can be private, the
        config can be missing, and the name can say nothing. Most models on Hugging Face are like
        this, which is why the feed only shows the ones that were labelled.</p>
      <p>The <a href="/not-qwen/">models that are not Qwen</a> page keeps the other side of the
        ledger: how many uploads showed no evidence, and what they declare as their base models.</p>`,
    },
    {
      heading: 'How the feed is built',
      html: `<p>Every hour, the newest uploads on Hugging Face are read through its public API, and the
        ones not seen before are classified. The API returns at most 1,000 models and cannot page
        back in time, and 1,000 uploads is about seven hours, so the job has slack for a few missed
        runs. A longer outage leaves a gap, which is recorded rather than hidden.</p>
      <p>The archive begins when tracking began. It cannot be backfilled.</p>
      <p>The checker on the <a href="/">home page</a> runs the same classifier in your browser,
        live against Hugging Face, so it can judge models that are not in the archive yet. A model
        page does the same from the server: <code>https://isitqwen.com/model/&lt;organisation&gt;/&lt;name&gt;</code>
        answers for any public model, whether or not it has been archived.</p>`,
    },
    {
      heading: 'Limits',
      html: `<ul>
        <li>Name-only verdicts can be wrong in either direction.</li>
        <li>The fingerprint reads <code>config.json</code> and <code>adapter_config.json</code>
          only. A repository that ships nothing but a GGUF file is not fingerprinted.</li>
        <li>The verdict is about lineage, not proportion: a merge that is five percent Qwen is
          labelled the same as a straight fine-tune.</li>
        <li>Only Hugging Face is covered.</li>
      </ul>`,
    },
  ],
};

/** The questions this site exists to answer, in the words people ask them. */
export const FAQ = [
  {
    question: 'Is this model a Qwen model?',
    answer: `Open its page here: <code>https://isitqwen.com/model/&lt;organisation&gt;/&lt;name&gt;</code>.
      It gives the verdict and the evidence behind it. If the model is not in the archive yet, the
      page checks Hugging Face when it is opened.`,
  },
  {
    question: 'How can I tell if a model is a Qwen fine-tune?',
    answer: `Look for a <code>base_model</code> entry in the model card metadata, a
      <code>base_model_name_or_path</code> in <code>adapter_config.json</code>, or a Qwen
      architecture in <code>config.json</code> such as a <code>model_type</code> of
      <code>qwen3</code>. A name that mentions Qwen is the weakest evidence of all.`,
  },
  {
    question: 'What share of Hugging Face uploads are Qwen?',
    answer: `The Qwendex answers that from the daily count: {share} of the {checked} uploads checked
      since {since} carried evidence of being Qwen. It is brought up to date every hour and written
      up once a month.`,
  },
  {
    question: 'Does &ldquo;no evidence found&rdquo; mean the model is not Qwen?',
    answer: `No. It means nothing in the repository points to Qwen. A model can be a Qwen fine-tune
      and say nothing about it: the base model can be left out of the card, and the config can be
      rewritten.`,
  },
  {
    question: 'What counts as a Qwen release?',
    answer: `Any upload with evidence stronger than its name: published by the Qwen organisation, a
      declared Qwen base model, Qwen ancestry up to three generations back, or a Qwen architecture
      in the config file. Name-only matches stay in the archive with that label.`,
  },
  {
    question: 'How current is the archive?',
    answer: `It is updated every hour. Tracking began on {since}, and a gap in coverage is recorded
      rather than hidden.`,
  },
  {
    question: 'Is this site affiliated with Qwen or Alibaba?',
    answer: `No. It is a satire, but the evidence is real. The names of models and organisations
      belong to their owners and are used only to identify the models being described.`,
  },
];
