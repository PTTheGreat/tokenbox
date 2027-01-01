import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { readPaste, type Line } from "../core/capture";
import { wipe } from "../core/encoding";
import { byRecent, isFrom, matches } from "../core/find";
import { analyze, type Issue } from "../core/health";
import { blankItem, platformName, type Item } from "../core/items";
import { NEARLY } from "../core/plan";
import { detectKey } from "../core/providers";
import type { Syncer } from "../core/sync";
import type { Vault } from "../core/vault";
import type { Request } from "../core/computers";
import { Asked } from "./Agents";
import { Detail } from "./Detail";
import { Editor } from "./Editor";
import { EnvImport } from "./EnvImport";
import { Health } from "./Health";
import { Icon } from "./icons";
import { Button, Confirm, IconButton, PlatformLogo, explain, lastFour, useApp, useReady } from "./parts";
import { Settings } from "./Settings";
import { Squirrel, Wordmark } from "./Squirrel";
import { Upgrade, usePlan } from "./Upgrade";

type View = { kind: "all" | "favorites" | "archived" | "health" | "settings" } | { kind: "tag" | "platform"; value: string };
type Pane = { mode: "none" } | { mode: "view"; id: string } | { mode: "edit"; item: Item; isNew: boolean };

const same = (a: View, b: View) => a.kind === b.kind && ("value" in a ? a.value : "") === ("value" in b ? b.value : "");

function SyncBadge({ vault, syncer, compact }: { vault: Vault; syncer: Syncer; compact?: boolean }) {
  const { t, account, platform, toast } = useApp();
  const s = syncer.state;
  const label = s === "synced" && vault.pending ? t.s_pending(vault.pending) : t[`s_${s}`];
  const icon = s === "offline" ? <Icon.Offline /> : s === "error" || s === "signed-out" ? <Icon.Alert /> : s === "syncing" ? <Icon.Sync className="spin" /> : <Icon.Check />;
  useReady(s === "signed-out" ? "confirm" : null);
  const again = async () => {
    if (s !== "signed-out") return syncer.run();
    if (platform.authWindow) return platform.authWindow("open");
    try {
      const rawKey = await account.confirm(vault);
      await platform.session?.save(rawKey, platform.api.token, vault.settings.autoLockMinutes);
      wipe(rawKey);
      await syncer.run();
    } catch (e) {
      toast(explain(e, t));
    }
  };
  return (
    <button type="button" className={`sync sync-${s}`} onClick={() => void again()} title={label} aria-label={label}>
      {icon}
      {!compact && <span>{label}</span>}
    </button>
  );
}

export function Shell({ vault, syncer, request, onRequestDone, onLock, onGone }: { vault: Vault; syncer: Syncer; request: Request | null; onRequestDone: () => void; onLock: () => void; onGone: () => void }) {
  const { t, platform, toast, copy, used } = useApp();
  const version = useSyncExternalStore(vault.subscribe, () => vault.version);
  const items = useMemo(() => (vault.locked ? [] : vault.items()), [vault, version]);
  const [view, setView] = useState<View>({ kind: "all" });
  const [pane, setPane] = useState<Pane>({ mode: "none" });
  const [query, setQuery] = useState("");
  const [env, setEnv] = useState<Line[] | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [dropping, setDropping] = useState(false);
  const [offer, setOffer] = useState(false);
  /** While an agent waits for a key: "away" as long as one is being saved for it, and then that key's id. */
  const [asking, setAsking] = useState("");
  const { plan, room, ask } = usePlan(true, items.length);
  const dirty = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let on = true;
    void analyze(items).then((r) => on && setIssues(r));
    return () => void (on = false);
  }, [items]);
  const troubled = new Set(issues.map((i) => i.itemId)).size;

  const live = items.filter((i) => !i.archived);
  const counts = (pick: (i: Item) => string[]) => {
    const m = new Map<string, number>();
    for (const i of live) for (const v of pick(i)) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const tags = counts((i) => i.tags);
  const platforms = counts((i) => [platformName(i)].filter(Boolean));

  const scoped = items.filter((i) => {
    if (view.kind === "archived") return i.archived;
    if (i.archived) return false;
    if (view.kind === "favorites") return i.favorite;
    if (view.kind === "tag") return i.tags.includes(view.value);
    if (view.kind === "platform") return platformName(i) === view.value;
    return true;
  });
  const q = query.trim().toLowerCase();
  // A search looks everywhere, whatever the sidebar says.
  const shown = byRecent(q ? items.filter((i) => matches(i, q)) : scoped, used);
  const host = platform.here?.host ?? "";
  const fromHere = q || view.kind !== "all" ? [] : shown.filter((i) => isFrom(i, host));
  const rest = shown.filter((i) => !fromHere.includes(i));

  /** Anything that would drop a half-written edit asks first. */
  const guard = (fn: () => void) => {
    if (pane.mode === "edit" && dirty.current) return setLeaving(() => fn);
    fn();
  };
  const show = (p: Pane) => {
    dirty.current = false;
    setPane(p);
  };
  const go = (v: View) =>
    guard(() => {
      setView(v);
      setQuery("");
      show({ mode: "none" });
    });
  const select = (id: string) => guard(() => show({ mode: "view", id }));
  const add = (item = blankItem({ tags: view.kind === "tag" ? [view.value] : [] })) =>
    guard(() => {
      if (!room) return setOffer(true);
      if (view.kind === "health" || view.kind === "settings") setView({ kind: "all" });
      show({ mode: "edit", item, isNew: true });
    });
  const bring = (item: Item) => {
    setAsking(room ? "away" : "");
    add(item);
  };
  const take = (text: string): boolean => {
    const r = readPaste(text);
    if (!r) return false;
    if ("env" in r) guard(() => setEnv(r.env));
    else add(r.item);
    return true;
  };
  const copyItem = (it: Item) => void copy(it.secret, it.id).then((ok) => ok && platform.done?.());

  useEffect(() => {
    const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea, select, [contenteditable]");
    const busy = () => !!document.querySelector("dialog[open]");
    const onPaste = (e: ClipboardEvent) => {
      if (busy() || (typing() && document.activeElement !== search.current)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      // The search box has the cursor in the popup, and a pasted key belongs in the vault rather than in there.
      if (document.activeElement === search.current && !detectKey(text).providers.length && !/\n/.test(text.trim())) return;
      if (take(text)) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if (busy() || e.isComposing) return;
      const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>(".row-main") ?? [])];
      const at = rows.indexOf(document.activeElement as HTMLButtonElement);
      const searching = document.activeElement === search.current;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      } else if (e.key === "/" && !typing()) {
        e.preventDefault();
        search.current?.focus();
      } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && (searching || at >= 0)) {
        e.preventDefault();
        const next = at + (e.key === "ArrowDown" ? 1 : -1);
        if (next < 0) search.current?.focus();
        else rows[next]?.focus();
      } else if (e.key === "Enter" && (searching ? q || platform.compact : at >= 0 && platform.compact)) {
        // Looking for a key is nearly always about copying it. A click shows the details instead.
        const it = [...fromHere, ...rest][Math.max(at, 0)];
        if (!it) return;
        e.preventDefault();
        copyItem(it);
      } else if (e.key === "Escape" && searching && query) {
        e.preventDefault();
        setQuery("");
      }
    };
    const hasFile = (e: DragEvent) => !busy() && !!e.dataTransfer?.types.includes("Files");
    const onDrag = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      setDropping(e.type === "dragover");
    };
    const onDrop = async (e: DragEvent) => {
      setDropping(false);
      if (!hasFile(e)) return;
      e.preventDefault();
      const file = e.dataTransfer!.files[0];
      if (file && !(file.size < 200_000 && take(await file.text()))) toast(t.import_bad);
    };
    const drop = (e: DragEvent) => void onDrop(e);
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    window.addEventListener("dragover", onDrag);
    window.addEventListener("dragleave", onDrag);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("dragover", onDrag);
      window.removeEventListener("dragleave", onDrag);
      window.removeEventListener("drop", drop);
    };
  });

  const save = async (it: Item) => {
    const saved = await vault.save(it);
    if (request && asking === "away") setAsking(saved.id);
    show({ mode: "view", id: saved.id });
    if (q && !matches(saved, q)) setQuery("");
    toast(t.stored);
  };

  const current = pane.mode === "view" ? vault.get(pane.id) : undefined;
  const title = "value" in view ? view.value : t[view.kind];
  const wide = view.kind === "health" || view.kind === "settings";
  const paneOpen = pane.mode === "edit" || !!current;

  const nav = (v: View, icon: React.ReactNode, label: string, n?: number, warn?: boolean) => (
    <button type="button" key={label} className="nav" aria-current={same(view, v) && !q ? "page" : undefined} onClick={() => go(v)}>
      {icon}
      <span>{label}</span>
      {!!n && <em className={warn ? "warn" : ""}>{n}</em>}
    </button>
  );
  const favorites = live.filter((i) => i.favorite).length;

  const rows = (group: Item[]) => (
    <ul>
      {group.map((it) => (
        <li key={it.id} className={pane.mode === "view" && pane.id === it.id ? "on" : ""}>
          <button type="button" className="row-main" onClick={() => select(it.id)}>
            <PlatformLogo of={it} size={38} />
            <span className="row-text">
              <b>{it.title}{it.favorite && <Icon.Star width={13} height={13} className="fav" />}</b>
              <span>{[platformName(it) !== it.title && platformName(it), ...it.tags].filter(Boolean).join(" · ") || "…"}</span>
            </span>
            {it === (fromHere[0] ?? rest[0]) && (q || platform.compact) && <kbd>↵ {t.copy}</kbd>}
            <code>{lastFour(it.secret)}</code>
          </button>
          <IconButton label={t.copy} className="row-copy" onClick={() => copyItem(it)}><Icon.Copy /></IconButton>
        </li>
      ))}
    </ul>
  );

  const detail =
    pane.mode === "edit" ? (
      <Editor
        key={pane.item.id}
        initial={pane.item}
        isNew={pane.isNew}
        others={items}
        onDirty={() => (dirty.current = true)}
        onEnv={(e) => {
          show({ mode: "none" });
          setEnv(e);
        }}
        onSave={save}
        onCancel={() => guard(() => {
          setAsking("");
          show(pane.isNew ? { mode: "none" } : { mode: "view", id: pane.item.id });
        })}
      />
    ) : current ? (
      <Detail
        key={current.id}
        item={current}
        onBack={() => show({ mode: "none" })}
        onEdit={() => show({ mode: "edit", item: current, isNew: false })}
        onTag={(tag) => go({ kind: "tag", value: tag })}
        onPatch={(p) => void vault.save({ ...current, ...p })}
        onDelete={async () => {
          await vault.remove(current.id);
          show({ mode: "none" });
          toast(t.deleted);
        }}
      />
    ) : null;

  const top = <TopBar vault={vault} syncer={syncer} onLock={onLock} onAdd={() => add()} />;

  return (
    <div className={`shell ${wide ? "is-wide" : ""} ${paneOpen ? "pane-open" : ""}`}>
      <aside className="side">
        <div className="side-top"><Wordmark size={26} /></div>
        <nav>
          {nav({ kind: "all" }, <Icon.Keys />, t.all, live.length)}
          {favorites > 0 && nav({ kind: "favorites" }, <Icon.Star />, t.favorites, favorites)}
          {nav({ kind: "health" }, <Icon.Health />, t.health, troubled, true)}
          {items.length > live.length && nav({ kind: "archived" }, <Icon.Archive />, t.archived, items.length - live.length)}
          {tags.length > 0 && <h3>{t.tags}</h3>}
          {tags.map(([v, n]) => nav({ kind: "tag", value: v }, <Icon.Tag />, v, n))}
          {platforms.length > 1 && <h3>{t.platforms}</h3>}
          {platforms.length > 1 && platforms.map(([v, n]) => nav({ kind: "platform", value: v }, <PlatformLogo of={live.find((i) => platformName(i) === v)!} size={18} />, v, n))}
        </nav>
        <div className="side-foot">
          <SyncBadge vault={vault} syncer={syncer} />
          {nav({ kind: "settings" }, <Icon.Settings />, t.settings)}
          <button type="button" className="nav" onClick={onLock}><Icon.Lock /><span>{t.lock}</span></button>
        </div>
      </aside>

      {wide ? (
        <section className="page">
          {top}
          {view.kind === "health" ? (
            <Health
              issues={issues}
              items={items}
              onPick={(id) => {
                setView({ kind: "all" });
                show({ mode: "view", id });
              }}
            />
          ) : (
            <Settings vault={vault} plan={plan} keys={items.length} onUpgrade={() => setOffer(true)} onGone={onGone} onEnv={setEnv} />
          )}
        </section>
      ) : (
        <>
          <section className="list-col">
            {top}
            <div className="search">
              <Icon.Search />
              <input ref={search} type="search" value={query} placeholder={t.search_hint} aria-label={t.search} autoFocus={platform.compact} onChange={(e) => setQuery(e.target.value)} spellCheck={false} autoComplete="off" />
              {!query && <kbd>/</kbd>}
            </div>
            {tags.length > 0 && !q && (
              <div className="filters">
                <button type="button" className="tag" aria-pressed={view.kind === "all"} onClick={() => go({ kind: "all" })}>{t.all}</button>
                {tags.map(([v]) => <button type="button" key={v} className="tag" aria-pressed={view.kind === "tag" && view.value === v} onClick={() => go({ kind: "tag", value: v })}>{v}</button>)}
              </div>
            )}
            <div className="list-head">
              <h1>{q ? t.search : title}</h1>
              <Button className="small" onClick={() => add()}><Icon.Plus />{t.add}</Button>
            </div>
            {shown.length ? (
              <div className="rows" ref={list}>
                {fromHere.length > 0 && <h2>{t.from_here}</h2>}
                {rows(fromHere)}
                {fromHere.length > 0 && rest.length > 0 && <h2>{t.recent}</h2>}
                {rows(rest)}
              </div>
            ) : (
              <Empty query={q ? query.trim() : ""} onAdd={() => add()} />
            )}
            {room <= NEARLY && (
              <p className="add-site">
                <span>{room ? t.up_left(room) : t.up_full(plan!.limit!)}</span>
                <Button className="small" onClick={() => setOffer(true)}>{t.up_see}</Button>
              </p>
            )}
            {platform.here?.add && <AddSite host={host} onAdd={platform.here.add} />}
          </section>
          <section className="detail-col">{detail ?? (live.length > 0 && <p className="pick">{t.pick_one}</p>)}</section>
        </>
      )}

      <nav className="tabs">
        <button type="button" aria-current={!wide ? "page" : undefined} onClick={() => go({ kind: "all" })}><Icon.Key /><span>{t.keys}</span></button>
        <button type="button" aria-current={view.kind === "health" ? "page" : undefined} onClick={() => go({ kind: "health" })}>
          <Icon.Health />{troubled > 0 && <i className="dot" />}<span>{t.health}</span>
        </button>
        <button type="button" aria-current={view.kind === "settings" ? "page" : undefined} onClick={() => go({ kind: "settings" })}><Icon.Settings /><span>{t.settings}</span></button>
      </nav>

      {dropping && <div className="dropping"><Icon.Download width={28} height={28} />{t.drop}</div>}
      {env && (
        <EnvImport
          lines={env}
          items={items}
          room={room}
          onClose={() => setEnv(null)}
          onSave={async (more) => {
            await vault.saveMany(more);
            setEnv(null);
            setView({ kind: "all" });
            toast(t.stored_n(more.length));
          }}
        />
      )}
      {offer && plan?.limit != null && <Upgrade plan={plan} room={room} ask={ask} onClose={() => setOffer(false)} />}
      {request && asking !== "away" && <Asked request={request} saved={asking} vault={vault} syncer={syncer} onNew={bring} onClose={onRequestDone} />}
      {leaving && (
        <Confirm
          title={t.discard_title}
          body=""
          go={t.discard}
          cancel={t.keep_editing}
          danger
          onClose={() => setLeaving(null)}
          onGo={() => {
            dirty.current = false;
            leaving();
            setLeaving(null);
          }}
        />
      )}
    </div>
  );
}

/** What the sidebar and the list's heading hold on wide screens sits up here on narrow ones. */
function TopBar({ vault, syncer, onLock, onAdd }: { vault: Vault; syncer: Syncer; onLock: () => void; onAdd: () => void }) {
  const { t, platform } = useApp();
  return (
    <div className="m-top">
      <Wordmark size={24} />
      <span className="grow" />
      <SyncBadge vault={vault} syncer={syncer} compact={syncer.state === "synced" && !vault.pending} />
      {platform.openFull && <IconButton label={t.full_page} onClick={platform.openFull}><Icon.Expand /></IconButton>}
      <IconButton label={t.lock} onClick={onLock}><Icon.Lock /></IconButton>
      <Button className="small" onClick={onAdd}><Icon.Plus />{t.add}</Button>
    </div>
  );
}

/** One line, only on a site that looks like it hands out keys and isn't covered yet. */
function AddSite({ host, onAdd }: { host: string; onAdd: () => Promise<boolean> }) {
  const { t, toast } = useApp();
  const [done, setDone] = useState(false);
  if (done) return null;
  return (
    <p className="add-site">
      <span>{t.also_here(host)}</span>
      <Button className="small" onClick={() => void onAdd().then((ok) => ok && (setDone(true), toast(t.turned_on)))}>{t.turn_on}</Button>
    </p>
  );
}

function Empty({ query, onAdd }: { query: string; onAdd: () => void }) {
  const { t, platform } = useApp();
  if (query) return <div className="empty"><h2>{t.no_match}</h2><p>{t.no_match_body(query)}</p></div>;
  return (
    <div className="empty first">
      <Squirrel pose="sit" width={116} />
      <h2>{t.empty_title}</h2>
      <p>{platform.compact ? t.empty_popup : t.empty_body}</p>
      <Button className="primary" onClick={onAdd}><Icon.Plus />{t.paste_key}</Button>
    </div>
  );
}
