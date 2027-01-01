import type { Plan } from "../shared/protocol";

/**
 * How many more keys can be added. Archived ones count, and so does nothing else. Without an answer from the server
 * there is no limit: being offline is no reason to turn a key away.
 */
export const roomFor = (plan: Plan | null, keys: number): number => (plan?.limit == null ? Infinity : Math.max(0, plan.limit - keys));

/** From here on it's worth saying how many are left, so that the last one doesn't come as a surprise. */
export const NEARLY = 3;
