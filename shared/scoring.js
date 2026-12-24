/**
 * The match score. The AI (or keyword matcher) only judges each requirement;
 * the number itself is always computed here, so it is repeatable and explainable.
 */
export const WEIGHTS = { must: 3, nice: 1 };
export const CREDIT = { met: 1, partial: 0.5, missing: 0 };

/** `achieved` holds indexes of requirements to count as fully met. */
export function scoreOf(requirements, achieved = new Set()) {
  let earned = 0;
  let total = 0;
  requirements.forEach((r, i) => {
    const weight = WEIGHTS[r.importance] ?? 1;
    total += weight;
    earned += weight * (achieved.has(i) ? 1 : CREDIT[r.status] ?? 0);
  });
  return total ? Math.round((earned / total) * 100) : 0;
}

/** Requirements that rewording alone can lift: partly met, with a suggested change pointing at them. */
export function fixedByChanges(requirements, changes) {
  const set = new Set();
  for (const c of changes) {
    for (const i of c.requirements) if (requirements[i]?.status === 'partial') set.add(i);
  }
  return set;
}
