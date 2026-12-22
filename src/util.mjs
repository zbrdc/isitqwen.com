/**
 * True when an id carries something shaped like a Hugging Face access token.
 * One upload was named after a token, so nothing shaped like a secret is
 * archived, counted, checked or echoed back.
 */
export const looksLikeSecret = (value) => /hf_[A-Za-z0-9]{20,}/.test(String(value ?? ''));

/** URL slug for a base model's hub page, e.g. Qwen/Qwen3-8B -> qwen3-8b. */
export function baseSlug(id) {
  const [org, name] = id.split('/');
  const text = org === 'Qwen' ? name : `${org}-${name}`;
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Run `fn` over `items` with at most `limit` in flight at once. */
export async function mapLimit(items, limit, fn) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      await fn(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
