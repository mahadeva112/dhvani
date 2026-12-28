/*
 * Credit limit: a ceiling on the ElevenLabs credits the voicing tools may
 * spend while this server runs, set by the user (DHVANI_CREDIT_LIMIT, or
 * dhvani_credit_limit when they ask). Each voicing call is estimated before
 * it starts and refused when it would go over; a call that fails gives its
 * estimate back. Estimates are rough (characters, as ElevenLabs counts them).
 *
 * Work that goes on after its call has answered can still fail: `owe` keeps
 * such a call's entry until the window says what was spent, and `settle`
 * then counts that in place of the estimate.
 */

const limitOf = (credits) => (Number(credits) > 0 ? Math.floor(Number(credits)) : null);

export const createBudget = (first) => {
  const budget = { limit: limitOf(first), spent: 0, log: [] };
  const owed = new Map();

  const budgetState = () => ({
    limit: budget.limit,
    spent: budget.spent,
    remaining: budget.limit === null ? null : Math.max(0, budget.limit - budget.spent),
    recent: budget.log.slice(-10),
  });

  /** Runs `work(cost, entry)` charged `estimate` credits against the limit; refused when over it, given back when it fails. */
  const charged = async (estimate, what, work) => {
    const cost = Math.max(0, Math.ceil(estimate));
    if (budget.limit !== null && budget.spent + cost > budget.limit) {
      throw new Error(
        `Over the credit limit the user set: ${what} needs about ${cost} ElevenLabs credits and ${Math.max(0, budget.limit - budget.spent)} of ` +
          `${budget.limit} are left. Nothing was spent. Ask the user whether to raise the limit (dhvani_credit_limit).`
      );
    }
    budget.spent += cost;
    const entry = { what, estimate: cost, at: new Date().toISOString() };
    budget.log.push(entry);
    try {
      return await work(cost, entry);
    } catch (err) {
      budget.spent -= cost;
      entry.refunded = true;
      throw err;
    }
  };

  /** The work of `entry` goes on in project `projectId`; what it spent is told later. */
  const owe = (projectId, entry) => {
    if (projectId && entry) owed.set(projectId, entry);
  };

  /** What the work going on in a project really spent, counted once. */
  const settle = (projectId, credits) => {
    const entry = owed.get(projectId);
    if (!entry || !Number.isFinite(credits)) return;
    owed.delete(projectId);
    const spent = Math.max(0, Math.ceil(credits));
    budget.spent += spent - entry.estimate;
    entry.spent = spent;
  };

  return { charged, budgetState, setLimit: (credits) => (budget.limit = limitOf(credits)), owe, settle };
};
