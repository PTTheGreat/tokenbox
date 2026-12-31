import type { Issue, IssueKind } from "../core/health";
import { platformName, type Item } from "../core/items";
import { Icon } from "./icons";
import { PlatformLogo, maskKey, useApp } from "./parts";

const ORDER: IssueKind[] = ["expired", "expiring", "duplicate", "unnamed", "old"];

export function Health({ issues, items, onPick }: { issues: Issue[]; items: Item[]; onPick: (id: string) => void }) {
  const { t } = useApp();
  const byId = new Map(items.map((i) => [i.id, i]));
  const n = new Set(issues.map((i) => i.itemId)).size;
  return (
    <div className="page-in">
      <header className="page-head">
        <h1>{n ? t.h_count(n) : t.h_ok}</h1>
        <p className="muted">{n ? t.h_private : `${t.h_ok_body} ${t.h_private}`}</p>
      </header>
      {ORDER.map((kind) => {
        const rows = issues.filter((i) => i.kind === kind && byId.has(i.itemId));
        if (!rows.length) return null;
        return (
          <section className="group" key={kind}>
            <h2 className={kind}>{t[`h_${kind}`]}<em>{rows.length}</em></h2>
            <p className="muted">{t[`h_${kind}_b`]}</p>
            <ul className="card">
              {rows.map((i) => {
                const it = byId.get(i.itemId)!;
                const note = kind === "expired" ? t.days_over(i.days!) : kind === "expiring" ? t.days_left(i.days!) : kind === "old" ? t.h_age(i.days!) : maskKey(it.secret);
                return (
                  <li key={i.itemId}>
                    <button type="button" onClick={() => onPick(i.itemId)}>
                      <PlatformLogo of={it} size={34} />
                      <span className="row-text"><b>{it.title}</b><span>{(platformName(it) !== it.title && platformName(it)) || t.unnamed}</span></span>
                      <small>{note}</small>
                      <Icon.Next />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
