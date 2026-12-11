// Running counters, kept per UTC day (and per hour for a rolling window).

export function emptyDay() {
  return { models: 0, qwen: 0, tiers: {}, relations: {}, bases: {}, orgs: {}, tasks: {} };
}

function bump(map, key) {
  if (!key) return;
  map[key] = (map[key] || 0) + 1;
}

/** Count one ingested model. `result` is what `classify` returned. */
export function recordModel(day, model, result) {
  day.models += 1;
  if (result.verdict !== 'yes') return;

  day.qwen += 1;
  bump(day.tiers, result.tier);
  bump(day.orgs, model.id.split('/')[0]);
  bump(day.tasks, model.task || 'untagged');

  const relations = new Set();
  for (const ev of result.evidence) {
    if (ev.relation) relations.add(ev.relation);
    if (ev.tier === 'declared' && ev.ref) bump(day.bases, ev.ref);
    if (ev.tier === 'lineage' && ev.via) bump(day.bases, ev.via);
  }
  for (const relation of relations) bump(day.relations, relation);
}

/** The `key` field is an internal de-duplication aid; it is not worth storing. */
export function publicEvidence(evidence) {
  return evidence.map(({ tier, relation, ref, via, text }) => {
    const ev = { tier };
    if (relation) ev.relation = relation;
    if (ref) ev.ref = ref;
    if (via) ev.via = via;
    if (text) ev.text = text;
    return ev;
  });
}
