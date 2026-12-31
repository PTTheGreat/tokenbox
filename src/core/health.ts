import { sha256Hex } from "./crypto";
import { isUnnamed, type Item } from "./items";

export type IssueKind = "expired" | "expiring" | "duplicate" | "unnamed" | "old";

export interface Issue {
  kind: IssueKind;
  itemId: string;
  /** for duplicates: the other item ids sharing the same secret */
  related?: string[];
  days?: number;
}

const DAY = 86_400_000;

export function daysUntil(dateIso: string, now = Date.now()): number {
  return Math.ceil((new Date(dateIso).getTime() - now) / DAY);
}

/** Local-only checks, the KeySquirrel equivalent of a password-manager security report. */
export async function analyze(items: Item[], now = Date.now()): Promise<Issue[]> {
  const issues: Issue[] = [];
  const live = items.filter((i) => !i.archived);
  const byHash = new Map<string, string[]>();
  for (const it of live) {
    if (it.secret) {
      const h = await sha256Hex(it.secret.trim());
      byHash.set(h, [...(byHash.get(h) ?? []), it.id]);
    }
    if (it.expiresAt) {
      const d = daysUntil(it.expiresAt, now);
      if (d < 0) issues.push({ kind: "expired", itemId: it.id, days: -d });
      else if (d <= 14) issues.push({ kind: "expiring", itemId: it.id, days: d });
    }
    if (isUnnamed(it)) issues.push({ kind: "unnamed", itemId: it.id });
    const issued = it.issuedAt ?? it.createdAt;
    const age = Math.floor((now - new Date(issued).getTime()) / DAY);
    if (age > 180) issues.push({ kind: "old", itemId: it.id, days: age });
  }
  for (const ids of byHash.values()) {
    if (ids.length > 1) for (const id of ids) issues.push({ kind: "duplicate", itemId: id, related: ids.filter((x) => x !== id) });
  }
  return issues;
}
