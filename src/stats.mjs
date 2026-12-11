// Running counters, kept per UTC day (and per hour for a rolling window).

export function emptyDay() {
  return {
    models: 0,
    qwen: 0,
    tiers: {},
    relations: {},
    bases: {},
    orgs: {},
    tasks: {},
    // The other side of the ledger: uploads with no Qwen evidence.
    otherBases: {},
    otherDeclared: 0,
    otherNone: 0,
  };
}

function bump(map, key) {
  if (!key) return;
  map[key] = (map[key] || 0) + 1;
}

/** Count one ingested model. `result` is what `classify` returned. */
export function recordModel(day, model, result) {
  day.models += 1;
  if (result.verdict !== 'yes') {
    // What an upload with no Qwen evidence says it is built on, if anything.
    // The presence of `otherBases` also marks the day as collected.
    day.otherBases ??= {};
    if (model.bases.length > 0) {
      day.otherDeclared = (day.otherDeclared ?? 0) + 1;
      for (const id of new Set(model.bases.map((base) => base.id))) bump(day.otherBases, id);
    } else {
      day.otherNone = (day.otherNone ?? 0) + 1;
    }
    return;
  }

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
