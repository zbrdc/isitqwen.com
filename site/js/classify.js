// Is it Qwen? — the classifier.
//
// This module runs unchanged in two places: in Node (the hourly ingest) and in the
// browser (the "Check a model" box). It must therefore stay free of platform APIs.
//
// A model is judged from three kinds of evidence, strongest first:
//   official     published by the Qwen org on Hugging Face
//   declared     the repo declares a Qwen base model (fine-tune, merge, adapter, quantisation)
//   lineage      the declared base is not named Qwen, but its own base model is
//   fingerprint  config.json or adapter_config.json gives the architecture away
//   name         nothing else; only the name or a tag mentions Qwen

/** Any id that mentions Qwen counts: the official org, mirrors, and re-uploads. */
export const QWEN = /qwen/i;

/**
 * True when an id carries something shaped like a Hugging Face access token.
 * One upload was named after a token, so nothing shaped like a secret is
 * archived, counted, checked or remembered.
 */
export const looksLikeSecret = (value) => /hf_[A-Za-z0-9]{20,}/.test(String(value ?? ''));
const OFFICIAL = /^Qwen\//;

/** Evidence tiers, strongest first. */
export const TIERS = ['official', 'declared', 'lineage', 'fingerprint', 'name'];

export const TIER_LABELS = {
  official: 'From the Qwen org',
  declared: 'Declared base',
  lineage: 'Qwen ancestry',
  fingerprint: 'Config fingerprint',
  name: 'Name or tag only',
};

export const RELATION_PHRASES = {
  finetune: 'fine-tune of',
  merge: 'merge of',
  adapter: 'adapter on',
  quantized: 'quantized from',
};

export function isQwenId(id) {
  return typeof id === 'string' && QWEN.test(id);
}

/**
 * Model cards may name a base model by its page URL. Keep the `org/name` id so
 * the evidence can link to it; anything else is left as written.
 */
export function normalizeModelId(value) {
  if (typeof value !== 'string') return value;
  const id = value.trim().replace(/^https?:\/\/(?:www\.)?huggingface\.co\//i, '').replace(/\/+$/, '');
  return /^[^/\s]+\/[^/\s]+$/.test(id) ? id : value.trim();
}

/**
 * What someone pasted, as a model id: a Hugging Face address (with or without
 * the scheme, and with a `/tree/main` or `/blob/main/config.json` tail), or a
 * bare `org/name`. Anything else is a search term, so this returns null.
 */
export function parseModelId(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  // Another site's address is not a model.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https?:\/\/(?:www\.)?huggingface\.co\//i.test(text)) return null;
  const parts = text
    .replace(/^https?:\/\//i, '')
    .replace(/^(?:www\.)?huggingface\.co\//i, '')
    .split(/[/?#]/)
    .filter(Boolean);
  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
}

/** Turn a Hugging Face API model object into the shape `classify` expects. */
export function fromHuggingFace(raw) {
  const card = raw.cardData || {};
  const relation = raw.baseModels?.relation || card.base_model_relation || null;
  const ids = [];
  const add = (id) => {
    if (typeof id !== 'string' || !id.trim()) return;
    const clean = normalizeModelId(id);
    if (!ids.includes(clean)) ids.push(clean);
  };
  for (const m of raw.baseModels?.models || []) add(m?.id);
  const declared = card.base_model;
  for (const id of Array.isArray(declared) ? declared : declared ? [declared] : []) add(id);
  return {
    id: raw.id,
    source: 'huggingface',
    url: `https://huggingface.co/${raw.id}`,
    createdAt: raw.createdAt || null,
    task: raw.pipeline_tag || card.pipeline_tag || null,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    bases: ids.map((id) => ({ id, relation })),
    fingerprint: null,
  };
}

/** Pick the fields we can judge from out of a config.json or adapter_config.json. */
export function fingerprintFromConfig(config, file = 'config.json') {
  if (!config || typeof config !== 'object') return null;
  const text = config.text_config && typeof config.text_config === 'object' ? config.text_config : {};
  return {
    file,
    modelType: config.model_type || text.model_type || null,
    architectures: [...(config.architectures || []), ...(text.architectures || [])].filter(
      (a) => typeof a === 'string',
    ),
    vocabSize: config.vocab_size ?? text.vocab_size ?? null,
    baseModel: file === 'adapter_config.json' ? config.base_model_name_or_path || null : null,
  };
}

/** The fingerprint as stored with a release: what the page shows as facts. */
export function fingerprintFacts(fp) {
  if (!fp || (!fp.modelType && fp.architectures.length === 0 && !fp.baseModel)) return null;
  return {
    file: fp.file,
    modelType: fp.modelType,
    architectures: fp.architectures,
    vocabSize: fp.vocabSize,
    baseModel: fp.baseModel,
  };
}

/** A plain sentence for one piece of evidence. */
export function describeEvidence(ev) {
  if (ev.relation && ev.ref) {
    const rel = RELATION_PHRASES[ev.relation] || 'derived from';
    return `${rel} ${ev.ref}${ev.via ? `, itself from ${ev.via}` : ''}`;
  }
  return ev.text || '';
}

/**
 * Decide whether a model is Qwen.
 *
 * @param model   { id, bases: [{id, relation}], tags, fingerprint }
 * @param lineage optional Map<baseId, { qwen: string|null }> from `resolveQwenAncestry`
 * @returns {{ verdict: 'yes'|'no', tier: string|null, evidence: object[] }}
 */
export function classify(model, { lineage } = {}) {
  const evidence = [];
  const add = (ev) => {
    const key = `${ev.tier}|${ev.relation || ''}|${ev.ref || ''}|${ev.via || ''}|${ev.text || ''}`;
    if (!evidence.some((e) => e.key === key)) evidence.push({ ...ev, key });
  };

  const hasBase = model.bases.length > 0;
  for (const base of model.bases) {
    if (isQwenId(base.id)) {
      add({ tier: 'declared', relation: base.relation, ref: base.id });
    } else {
      const via = lineage?.get(base.id)?.qwen;
      if (via) add({ tier: 'lineage', relation: base.relation, ref: base.id, via });
    }
  }

  const fp = model.fingerprint;
  if (fp) {
    if (fp.baseModel && isQwenId(fp.baseModel)) {
      add({ tier: 'declared', relation: 'adapter', ref: fp.baseModel });
    }
    const arch = [fp.modelType, ...(fp.architectures || [])].filter(Boolean).find((v) => QWEN.test(v));
    if (arch) add({ tier: 'fingerprint', text: `architecture is ${arch}`, ref: arch });
  }

  if (OFFICIAL.test(model.id)) {
    add({ tier: 'official', text: 'published by the Qwen org' });
  } else if (!hasBase) {
    // A declared non-Qwen base is taken at its word; only then does a name alone not count.
    if (QWEN.test(model.id)) add({ tier: 'name', text: 'the name says Qwen' });
    else if (model.tags.some((t) => QWEN.test(t))) add({ tier: 'name', text: 'tagged qwen' });
  }

  evidence.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier));
  return {
    verdict: evidence.length > 0 ? 'yes' : 'no',
    tier: evidence[0]?.tier ?? null,
    evidence,
  };
}

/**
 * Walk up the base-model chain of each id and find the nearest Qwen ancestor.
 *
 * @param baseIds  ids to resolve (the declared bases that are not themselves named Qwen)
 * @param lookup   async (id) => string[] | null   the declared bases of `id`; null when unknown
 * @param cache    optional Map<id, { bases: string[]|null }> shared between calls
 * @param maxDepth how many generations to follow
 * @returns Map<baseId, { qwen: string|null }>
 */
export async function resolveQwenAncestry(baseIds, lookup, { cache = new Map(), maxDepth = 3 } = {}) {
  const result = new Map();
  const basesOf = async (id) => {
    if (!cache.has(id)) cache.set(id, { bases: await lookup(id) });
    return cache.get(id).bases;
  };

  for (const root of baseIds) {
    if (result.has(root)) continue;
    let frontier = [root];
    const seen = new Set(frontier);
    let found = null;

    for (let depth = 1; depth <= maxDepth && frontier.length > 0 && !found; depth++) {
      const parents = await Promise.all(frontier.map(basesOf));
      const next = [];
      for (const list of parents) {
        if (!list) continue;
        for (const parent of list) {
          if (isQwenId(parent)) {
            found = parent;
            break;
          }
          if (!seen.has(parent)) {
            seen.add(parent);
            next.push(parent);
          }
        }
        if (found) break;
      }
      frontier = next;
    }
    result.set(root, { qwen: found });
  }
  return result;
}
