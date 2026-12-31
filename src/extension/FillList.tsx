import { useEffect, useMemo, useRef, useState } from "react";
import { forField, matches } from "../core/find";
import { platformName, variables, type Item, type Variable } from "../core/items";
import type { Vault } from "../core/vault";
import { Icon } from "../ui/icons";
import { ErrorNote, PlatformLogo, maskKey, useAction, useApp } from "../ui/parts";
import { Squirrel } from "../ui/Squirrel";
import type { Door } from "./door";
import type { FillTicket } from "./messages";

const SHOWN = 4;

/**
 * True once this list has been in plain sight for a moment: not covered, not see-through, not just
 * slid under the pointer. A page can't trick you into handing it a key with a click meant for something else.
 */
function useInSight() {
  const ref = useRef<HTMLDivElement>(null);
  const since = useRef(0);
  useEffect(() => {
    const options = { threshold: 0.9, trackVisibility: true, delay: 100 } as IntersectionObserverInit;
    const eye = new IntersectionObserver((seen) => {
      const now = seen.at(-1) as IntersectionObserverEntry & { isVisible?: boolean };
      since.current = now.isVisible ? since.current || performance.now() : 0;
    }, options);
    eye.observe(ref.current!);
    return () => eye.disconnect();
  }, []);
  return { ref, inSight: () => since.current > 0 && performance.now() - since.current > 350 };
}

/** The part of a credential this field takes, or all its parts when that isn't clear. */
function partsFor(it: Item, field: FillTicket): Variable[] {
  const all = variables(it);
  const exact = all.filter((v) => v.name === field.variable.trim().toUpperCase());
  return exact.length ? exact : all;
}

export function FillList({ ticket, door, unlock, onFill, onClose }: { ticket: FillTicket; door: Door; unlock: () => Promise<Vault>; onFill: (it: Item, v: Variable) => void; onClose: () => void }) {
  const { t, used } = useApp();
  const [query, setQuery] = useState("");
  const a = useAction();
  const { ref, inSight } = useInSight();
  const vault = door.at === "open" ? door.vault : null;
  const live = useMemo(() => (vault ? forField(vault.items().filter((it) => !it.archived), ticket, used) : []), [vault, vault?.version, ticket, used]);
  const q = query.trim().toLowerCase();
  const rows = live.filter((it) => !q || matches(it, q)).flatMap((it) => partsFor(it, ticket).map((v) => ({ it, v }))).slice(0, SHOWN);
  const first = `${rows[0]?.it.id}${rows[0]?.v.name}`;

  useEffect(() => {
    // ArrowDown in the page's field lands here.
    const focus = () => document.activeElement === document.body && ref.current?.querySelector<HTMLElement>("button")?.focus();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [ref]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onClose();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...ref.current!.querySelectorAll<HTMLElement>("button, input")];
    all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  };

  return (
    <div className="fill" ref={ref} role="group" aria-label={t.fill_to(ticket.host)} onKeyDown={onKeyDown}>
      {!vault ? (
        <button type="button" className="fill-row" disabled={a.busy} onClick={() => inSight() && void a.run(unlock)}>
          <span className="fill-face"><Squirrel pose="asleep" width={30} /></span>
          <b>{a.busy ? t.waiting : t.fill_locked}</b>
          <Icon.Passkey />
        </button>
      ) : (
        rows.map(({ it, v }) => (
          <button type="button" className="fill-row" key={it.id + v.name} onClick={() => inSight() && onFill(it, v)}>
            <PlatformLogo of={it} size={32} />
            <span className="row-text">
              <b>{it.title}</b>
              <span>{v.label || ticket.both ? <code>{v.name}</code> : platformName(it)}</span>
            </span>
            <code>{maskKey(v.value).slice(-8)}</code>
            {q && `${it.id}${v.name}` === first && <kbd>↵</kbd>}
          </button>
        ))
      )}
      {vault && !live.length && <p className="fill-none">{t.fill_none}</p>}
      {vault && live.length > 0 && !rows.length && <p className="fill-none">{t.no_match}</p>}
      <ErrorNote>{a.error}</ErrorNote>
      <footer>
        {live.length > SHOWN && (
          <label>
            <Icon.Search width={15} height={15} />
            <input
              value={query}
              placeholder={t.fill_search(live.length)}
              aria-label={t.search}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing || !rows[0] || !inSight()) return;
                onFill(rows[0].it, rows[0].v);
              }}
            />
          </label>
        )}
        <small>{t.fill_to(ticket.host)}</small>
      </footer>
    </div>
  );
}
