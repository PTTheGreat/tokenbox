import { sha256Hex } from "./crypto";
import type { Item } from "./vault";

export type IssueKind = "expired" | "expiring" | "duplicate" | "no-purpose" | "old" | "prod-no-expiry";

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

/** Local-only checks, the TokenBox equivalent of a password-manager security report. */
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
    if (!it.purpose.trim()) issues.push({ kind: "no-purpose", itemId: it.id });
    const issued = it.issuedAt ?? it.createdAt;
    const age = Math.floor((now - new Date(issued).getTime()) / DAY);
    if (age > 180) issues.push({ kind: "old", itemId: it.id, days: age });
  }
  for (const ids of byHash.values()) {
    if (ids.length > 1) for (const id of ids) issues.push({ kind: "duplicate", itemId: id, related: ids.filter((x) => x !== id) });
  }
  return issues;
}

/** Very small strength estimate for the master password. Returns 0–4. */
export function passwordScore(pw: string): number {
  if (pw.length < 10) return 0;
  let classes = 0;
  if (/[a-z]/.test(pw)) classes++;
  if (/[A-Z]/.test(pw)) classes++;
  if (/\d/.test(pw)) classes++;
  if (/[^A-Za-z0-9]/.test(pw)) classes++;
  const unique = new Set(pw).size;
  let s = 1;
  if (pw.length >= 12 && classes >= 2) s++;
  if (pw.length >= 14 && classes >= 3) s++;
  if ((pw.length >= 18 || (pw.length >= 14 && classes === 4)) && unique >= 10) s++;
  if (unique < 5) s = Math.min(s, 1);
  return s;
}
