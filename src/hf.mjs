// Hugging Face client: only the three reads the ingest needs.
import { fingerprintFromConfig, fromHuggingFace } from '../site/js/classify.js';

const ENDPOINT = (process.env.HF_ENDPOINT || 'https://huggingface.co').replace(/\/+$/, '');
const TOKEN = process.env.HF_TOKEN || '';
const EXPAND = ['baseModels', 'cardData', 'tags', 'createdAt', 'pipeline_tag'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GET with a timeout and a few retries. Client errors (401 for a missing or gated
 * repo, 404, ...) are answers and are returned as-is; only network faults, 429 and
 * 5xx are retried, and those throw when the retries run out.
 */
async function request(path, { timeoutMs = 30000, retries = 3 } = {}) {
  const headers = { 'User-Agent': 'isitqwen.com/1.0 (+https://isitqwen.com)' };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let wait = 1000 * 2 ** attempt;
    try {
      const res = await fetch(ENDPOINT + path, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok || (res.status < 500 && res.status !== 429)) return res;
      lastError = new Error(`HTTP ${res.status} for ${path}`);
      const retryAfter = Number(res.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) wait = retryAfter * 1000;
    } catch (err) {
      lastError = err;
    }
    if (attempt < retries) await sleep(wait);
  }
  throw lastError;
}

async function readJson(path, opts) {
  const res = await request(path, opts);
  if (!res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

const encodeId = (id) => id.split('/').map(encodeURIComponent).join('/');
const expandQuery = () => {
  const qs = new URLSearchParams();
  for (const field of EXPAND) qs.append('expand[]', field);
  return qs;
};

/** The newest models on the Hub, newest first. The API caps this at 1000 and has no paging. */
export async function listNewest(limit = 1000) {
  const qs = new URLSearchParams({ sort: 'createdAt', direction: '-1', limit: String(limit) });
  for (const field of EXPAND) qs.append('expand[]', field);
  const raw = await readJson(`/api/models?${qs}`);
  if (!Array.isArray(raw)) throw new Error('unexpected response from the Hugging Face model list');
  return raw.filter((m) => m?.id && m.createdAt).map(fromHuggingFace);
}

/** Every model one organisation has published, newest first. The API caps this at 1000. */
export async function listByAuthor(author, limit = 1000) {
  const qs = new URLSearchParams({ author, sort: 'createdAt', direction: '-1', limit: String(limit) });
  for (const field of EXPAND) qs.append('expand[]', field);
  const raw = await readJson(`/api/models?${qs}`);
  if (!Array.isArray(raw)) throw new Error(`unexpected response from the Hugging Face model list for ${author}`);
  return raw.filter((m) => m?.id && m.createdAt).map(fromHuggingFace);
}

/** One model with its declared lineage, or null when it is missing, private or gated. */
export async function getModel(id, opts = {}) {
  const raw = await readJson(`/api/models/${encodeId(id)}?${expandQuery()}`, opts);
  return raw?.id ? fromHuggingFace(raw) : null;
}

/** The declared bases of one model, or null when it cannot be read. */
export async function getBases(id, opts = {}) {
  const model = await getModel(id, opts);
  return model ? model.bases.map((b) => b.id) : null;
}

/** What config.json or adapter_config.json gives away, or null when neither is readable. */
export async function getFingerprint(id, opts = {}) {
  for (const file of ['config.json', 'adapter_config.json']) {
    try {
      const res = await request(`/${encodeId(id)}/raw/main/${file}`, { timeoutMs: 15000, retries: 1, ...opts });
      if (!res.ok) continue;
      const text = await res.text();
      if (text.length > 2_000_000 || !text.trimStart().startsWith('{')) continue;
      return fingerprintFromConfig(JSON.parse(text), file);
    } catch {
      // A repo we cannot read is a repo we cannot fingerprint.
    }
  }
  return null;
}
