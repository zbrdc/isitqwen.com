/** One definition, shared with the browser: see the classifier. */
export { looksLikeSecret } from '../site/js/classify.js';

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
