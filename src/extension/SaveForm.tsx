import { useEffect, useMemo, useRef, useState } from "react";
import { addHalf, itemFrom, replaceKey, type Capture } from "../core/capture";
import { samePlatform, type Item } from "../core/items";
import { getProvider } from "../core/providers";
import { NEARLY, roomFor } from "../core/plan";
import { syncOnce } from "../core/sync";
import type { Vault } from "../core/vault";
import { Icon } from "../ui/icons";
import { Button, ErrorNote, IconButton, PlatformLogo, TagPicker, knownTags, maskKey, useAction, useApp } from "../ui/parts";
import type { Intent } from "../ui/platform";
import { Squirrel } from "../ui/Squirrel";
import { Bought, usePlan } from "../ui/Upgrade";
import type { Door } from "./door";
import { DRAFT, LAST_KEY, type Draft, type LastSaved, type SaveTicket } from "./messages";

const isPart = (it: Item, k: Capture) => it.secret === k.secret || it.fields.some((f) => f.value === k.secret);

/**
 * "What's it for?", for a key that was just copied. Everything else is already filled in.
 * `unlock` opens the vault right here, or is null where the passkey prompt needs a window of its own.
 */
export function SaveForm({ ticket, door, unlock, signIn, onSaved, onDone, onClose }: {
  ticket: SaveTicket;
  door: Door;
  unlock: (() => Promise<Vault>) | null;
  signIn: (intent: Intent) => void;
  /** It's in the vault. From here on, another copied key is a new question. */
  onSaved: () => void;
  /** And that has been on screen long enough to read. */
  onDone: () => void;
  onClose: () => void;
}) {
  const { t, platform, account } = useApp();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [service, setService] = useState<string | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [into, setInto] = useState("");
  const [twin, setTwin] = useState<Item | null>(null);
  const [apart, setApart] = useState(false);
  const [away, setAway] = useState(false);
  const [done, setDone] = useState("");
  const [full, setFull] = useState(false);
  const a = useAction();
  const title = useRef<HTMLInputElement>(null);

  const vault = door.at === "open" ? door.vault : null;
  const items = useMemo(() => vault?.items() ?? [], [vault, vault?.version]);
  const { plan, room, ask } = usePlan(!!vault, items.length);
  const keys = ticket.keys.map((k) => (service !== null && !getProvider(k.provider) ? { ...k, service: service.trim() || k.service } : k));
  const one = keys.length === 1 ? keys[0] : null;
  const picked = keys.filter((k) => !off.includes(k.secret));

  useEffect(() => {
    void chrome.storage.session.get(DRAFT + ticket.id).then((s) => setDraft((s[DRAFT + ticket.id] as Draft | undefined) ?? { title: ticket.keys.length === 1 ? ticket.keys[0].name : "", tags: [] }));
  }, [ticket.id]);
  const change = (p: Partial<Draft>) => {
    const next = { ...draft!, go: false, ...p };
    setDraft(next);
    void chrome.storage.session.set({ [DRAFT + ticket.id]: next });
  };

  // The page gives this frame the cursor once it's on screen.
  useEffect(() => {
    const focus = () => document.activeElement === document.body && title.current?.focus();
    window.addEventListener("focus", focus);
    if (document.hasFocus()) focus();
    return () => window.removeEventListener("focus", focus);
  }, [draft === null]);

  const finish = (message: string) => {
    onSaved();
    setDone(message);
    setTimeout(onDone, 1500);
  };

  const save = (how: "ask" | "new" | "replace" | "join") =>
    a.run(async () => {
      const v = vault ?? (await unlock!());
      const all = v.items();
      const fresh = picked.filter((k) => !all.some((it) => isPart(it, k)));
      const name = draft!.title.trim();
      if (!fresh.length) return finish(t.stored_already);

      let saved: Item[];
      const target = how === "replace" ? (v.get(into) ?? twin) : undefined;
      const other = how === "join" && ticket.joins ? v.get(ticket.joins.item) : undefined;
      if (fresh.length === 1 && target) saved = [await v.save(replaceKey(target, fresh[0], name, draft!.tags))];
      else if (fresh.length === 1 && other) await v.saveMany((saved = [addHalf(other, ticket.joins!.key, fresh[0])]));
      else {
        const same = how === "ask" && fresh.length === 1 && name ? all.find((it) => !it.archived && samePlatform(it, itemFrom(fresh[0], name, [])) && it.title.toLowerCase() === name.toLowerCase()) : undefined;
        if (same) return setTwin(same);
        // What's in the vault and what the server last said are both on this device, so nobody waits for this.
        if (fresh.length > roomFor(await account.knownPlan(), all.length)) return setFull(true);
        await v.saveMany((saved = fresh.map((k) => itemFrom(k, name, draft!.tags))));
      }

      if (fresh.length === 1) {
        const last: LastSaved = { tab: ticket.tab, at: Date.now(), item: saved[0].id, title: saved[0].title, key: { ...fresh[0], secret: fresh[0].secret.slice(0, 6), parts: [] } };
        await chrome.storage.session.set({ [LAST_KEY]: last });
      }
      finish(target ? t.stored_replaced : saved.length > 1 ? t.stored_n(saved.length) : t.stored);
      if (platform.api.token) await syncOnce(platform.api, platform.cache, v).catch(() => {});
    });

  // Signing in happened in another window, after "Save" was pressed here.
  useEffect(() => {
    if (vault && draft?.go && !done) {
      change({ go: false });
      void save(into ? "replace" : "ask");
    }
  }, [vault, draft?.go]);
  const leaveFor = (intent: Intent) => {
    change({ go: true });
    setAway(true);
    signIn(intent);
  };
  const press = (how: Parameters<typeof save>[0]) => (door.at === "none" ? leaveFor("create") : vault || unlock ? void save(how) : leaveFor("open"));

  if (!draft) return null;
  if (done) {
    return (
      <div className="stored" role="status">
        <Squirrel width={104} />
        <b>{done}</b>
      </div>
    );
  }

  const alike = one && vault ? items.filter((it) => !it.archived && samePlatform(it, itemFrom(one, "", []))) : [];
  const locked = door.at === "locked";
  const joins = one && !apart ? ticket.joins : undefined;
  const head = one ? (
    <div className="s-key">
      <PlatformLogo of={one} size={40} />
      <div>
        {getProvider(one.provider) ? <b>{getProvider(one.provider)!.name}</b> : <input className="s-name" value={service ?? one.service} aria-label={t.other_ph} placeholder={t.other_ph} spellCheck={false} onChange={(e) => setService(e.target.value)} />}
        <code>{[one, ...one.parts.map((p) => ({ secret: p.value }))].map((k) => maskKey(k.secret)).join("  ")}</code>
      </div>
    </div>
  ) : (
    <ul className="picks">
      {keys.map((k) => (
        <li key={k.secret}>
          <label>
            <input type="checkbox" checked={!off.includes(k.secret)} onChange={() => setOff(off.includes(k.secret) ? off.filter((s) => s !== k.secret) : [...off, k.secret])} />
            <PlatformLogo of={k} size={30} />
            <span><b>{k.env || k.label || getProvider(k.provider)?.name || k.service}</b><code>{maskKey(k.secret)}</code></span>
          </label>
        </li>
      ))}
    </ul>
  );
  const close = <IconButton label={t.close} className="s-close" onClick={onClose}><Icon.Close /></IconButton>;
  const go = (label: string, how: Parameters<typeof save>[0], className = "primary") => (
    <Button className={className} busy={a.busy} disabled={!picked.length} onClick={() => press(how)}>
      {locked && className.startsWith("primary") && <Icon.Passkey width={19} height={19} />}
      {a.busy && locked ? t.waiting : label}
    </Button>
  );

  if (full && vault && plan?.limit != null) {
    return (
      <div className="save" role="group" aria-label={t.save}>
        {close}
        {head}
        <div className="s-ask">
          <b>{room ? t.up_too_many(room) : t.up_full(plan.limit)}</b>
          <p>{t.up_waits}</p>
        </div>
        <ErrorNote>{a.error}</ErrorNote>
        <div className="row">
          <Button onClick={() => setFull(false)}>{t.back}</Button>
          <Bought className="primary" ask={ask} onDone={() => (setFull(false), void save("ask"))} />
        </div>
      </div>
    );
  }

  // One question at a time.
  if (twin || joins) {
    return (
      <div className="save" role="group" aria-label={t.save}>
        {close}
        {head}
        <div className="s-ask">
          <b>{twin ? t.twin_t(twin.title) : t.join_t(joins!.title)}</b>
          <p>{twin ? t.twin_b : t.join_b}</p>
        </div>
        <ErrorNote>{a.error}</ErrorNote>
        <div className="row">
          {twin ? go(t.twin_new, "new", "") : <Button onClick={() => setApart(true)}>{t.join_no}</Button>}
          {twin ? go(t.twin_replace, "replace") : go(t.join_go, "join")}
        </div>
      </div>
    );
  }

  return (
    <form
      className="save"
      aria-label={t.save}
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (picked.length) press(into ? "replace" : "ask");
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      {close}
      {head}
      <label className="f">
        <span>{one ? t.what_for : t.what_for_many}</span>
        <input ref={title} value={draft.title} placeholder={t.what_for_ph} maxLength={120} onChange={(e) => change({ title: e.target.value })} />
      </label>
      <TagPicker value={draft.tags} known={knownTags(items, t)} onChange={(tags) => change({ tags })} />
      {alike.length > 0 && (
        <select className="s-into" value={into} aria-label={t.as_new} onChange={(e) => setInto(e.target.value)}>
          <option value="">{t.as_new}</option>
          {alike.slice(0, 20).map((it) => <option key={it.id} value={it.id}>{t.as_replace(it.title)} ••••{it.secret.slice(-4)}</option>)}
        </select>
      )}
      {vault && room <= NEARLY && !into && <p className="hint">{room ? t.up_left(room) : t.up_too_many(0)}</p>}
      <ErrorNote>{a.error}</ErrorNote>
      {away && !vault && <p className="s-away">{t.finish_window}</p>}
      {door.at === "none" ? (
        <>
          <Button type="submit" className="primary"><Icon.Passkey width={19} height={19} />{t.first_vault}</Button>
          <Button className="ghost" onClick={() => leaveFor("open")}>{t.have_vault}</Button>
        </>
      ) : (
        <Button type="submit" className="primary" busy={a.busy} disabled={!picked.length}>
          {locked && <Icon.Passkey width={19} height={19} />}
          {a.busy && locked ? t.waiting : one ? t.save : t.save_n(picked.length)}
        </Button>
      )}
    </form>
  );
}
