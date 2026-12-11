# isitqwen.com

"Is it Qwen?" Yes. A site that labels new model releases on Hugging Face that are Qwen.

## How it works

- `src/update.mjs` runs hourly. It reads the newest uploads from the Hugging Face API, classifies
  the ones it has not seen before, appends the Qwen ones to `data/releases.jsonl`, and rebuilds the
  JSON the site reads.
- `site/js/classify.js` is the classifier. The same file runs in Node (the ingest) and in the
  browser (the "Check a model" box on the home page, which asks Hugging Face directly).
- `site/` is the site: plain HTML, CSS and JavaScript, no build step and no dependencies.

## Requirements

Node 18 or newer. There is nothing to install.

## Commands

| Command | What it does |
|---|---|
| `npm run update` | One ingest run, then rebuild the site data. |
| `npm run build` | Rebuild `site/data/` from the store, without fetching. |
| `npm run serve` | Serve `site/` at http://127.0.0.1:4173 (set `PORT` to change it). |
| `npm test` | Run the classifier tests. |

## Layout

```
site/              the site
  index.html       home: the answer, the feed, the checker, the numbers
  methodology/     how a verdict is reached
  about/           what this is, and what it is not
  js/classify.js   the classifier, shared with the ingest
  js/app.js        feed, filters, checker, charts
  data/            generated: latest.json, stats.json, days/<date>.json
src/               the ingest
  update.mjs       fetch, classify, store, rebuild
  hf.mjs           Hugging Face client
  build.mjs        writes site/data/
  stats.mjs        running counters
  store.mjs        atomic JSON and JSONL helpers
  serve.mjs        static preview server
data/              the archive and ingest state (not served)
test/              classifier tests
```

## The evidence tiers

Strongest first. Every verdict shows its strongest tier.

1. **official**: published by the `Qwen` organisation.
2. **declared**: the repository declares a Qwen base model (fine-tune, merge, adapter, quantisation).
3. **lineage**: the declared base is not named Qwen, but its own base model is (up to three generations).
4. **fingerprint**: `config.json` names a Qwen architecture, or `adapter_config.json` names a Qwen base.
5. **name**: nothing else; only the name or a tag mentions Qwen.

A declared non-Qwen base is taken at its word unless a fingerprint contradicts it. A model with no
evidence is counted but not stored, and the checker reports it as "no evidence found".

## Deploying

Not set up yet. When it is:

- Serve `site/` from the web root.
- Keep `data/` outside the web root on persistent storage. It is the archive, and it cannot be
  re-fetched.
- Run `node src/update.mjs` every hour.
- Set `HF_TOKEN` if the API rate limit ever becomes a problem.

## Things to know

- The API returns at most 1,000 models and cannot page back in time. 1,000 uploads is about seven
  hours, so the hourly job has slack for a few missed runs; a longer outage leaves a gap, which is
  recorded in `data/state.json` and shown in the stats.
- The archive starts with the first run. It cannot be backfilled.
- `site/data/` is generated and git-ignored. `data/` is tracked because it is the only copy of the
  archive.
- The display typeface is Big Shoulders Display, under the SIL Open Font License
  (`site/fonts/OFL.txt`).
