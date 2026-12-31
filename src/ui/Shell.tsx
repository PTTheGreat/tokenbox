import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { analyze, type Issue } from "../core/health";
import { blankItem, type Item } from "../core/items";
import { detectKey, getProvider, parseDotenv, providerFromEnvName } from "../core/providers";
import type { Syncer } from "../core/sync";
import type { Vault } from "../core/vault";
import { wipe } from "../core/encoding";
import { Detail } from "./Detail";
import { Editor } from "./Editor";
import { Health } from "./Health";
import { Icon, Logo } from "./icons";
import { EnvImport } from "./EnvImport";
import { Button, Confirm, IconButton, ProviderLogo, explain, maskKey, useApp } from "./parts";
import { Settings } from "./Settings";

export type View = { kind: "all" | "favorites" | "archived" | "health" | "settings" } | { kind: "project" | "provider"; value: string };
type Pane = { mode: "none" } | { mode: "view"; id: string } | { mode: "edit"; item: Item; isNew: boolean };

const same = (a: View, b: View) => a.kind === b.kind && ("value" in a ? a.value : "") === ("value" in b ? b.value : "");

function matches(it: Item, q: string): boolean {
  const p = getProvider(it.provider);
  const hay = [it.title, it.purpose, it.project, it.account, it.notes, p.name, p.env, ...it.tags, ...it.fields.filter((f) => !f.secret).map((f) => `${f.label} ${f.value}`)].join("\n").toLowerCase();
  // Keys match by what's visible in a provider's dashboard: how they start and how they end.
  const key = it.secret.toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w) || (w.length >= 2 && (key.endsWith(w) || key.startsWith(w))));
}

/** A new item from pasted text, or the lines of a .env file, or null for anything else. */
export function readPaste(text: string): { item: Item } | { env: { name: string; value: string }[] } | null {
  const s = text.trim();
  if (!s || s.length > 200_000) return null;
  if (!/\s/.test(s) && !/^[A-Za-z_]\w*=/.test(s)) {
    const d = detectKey(s);
    if (!d.providers.length && (s.length < 20 || /^https?:/.test(s))) return null;
    const provider = d.providers[0] ?? "custom";
    return { item: blankItem({ secret: s, provider, title: d.providers.length ? getProvider(provider).name : "" }) };
  }
  const env = parseDotenv(s).filter((l) => l.value.length >= 8);
  if (env.length === 1 && s.split("\n").length === 1) {
    const provider = detectKey(env[0].value).providers[0] ?? providerFromEnvName(env[0].name) ?? "custom";
    return { item: blankItem({ secret: env[0].value, provider, title: provider === "custom" ? env[0].name : getProvider(provider).name }) };
  }
  return env.length ? { env } : null;
}

export function SyncBadge({ vault, syncer, compact }: { vault: Vault; syncer: Syncer; compact?: boolean }) {
  const { t, account, platform, toast } = useApp();
  const s = syncer.state;
  const pending = vault.pending;
  const label = s === "synced" && pending ? t.s_pending(pending) : t[`s_${s}`];
  const icon = s === "offline" ? <Icon.Offline /> : s === "error" || s === "signed-out" ? <Icon.Alert /> : s === "syncing" ? <Icon.Sync className="spin" /> : <Icon.Check />;
  const again = async () => {
    if (s !== "signed-out") return syncer.run();
    if (platform.authWindow) return platform.authWindow("open");
    try {
      const rawKey = await account.confirm(vault.accountId);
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

export function Shell({ vault, syncer, onLock, onGone }: { vault: Vault; syncer: Syncer; onLock: () => void; onGone: () => void }) {
  const { t, platform, toast, copy } = useApp();
  const version = useSyncExternalStore(vault.subscribe, () => vault.version);
  const items = useMemo(() => (vault.locked ? [] : vault.items()), [vault, version]);
  const [view, setView] = useState<View>({ kind: "all" });
  const [pane, setPane] = useState<Pane>({ mode: "none" });
  const [query, setQuery] = useState("");
  const [env, setEnv] = useState<{ name: string; value: string }[] | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const dirty = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let on = true;
    void analyze(items).then((r) => on && setIssues(r));
    return () => void (on = false);
  }, [items]);
  const troubled = new Set(issues.map((i) => i.itemId)).size;

  const live = items.filter((i) => !i.archived);
  const counts = (pick: (i: Item) => string) => {
    const m = new Map<string, number>();
    for (const i of live) if (pick(i)) m.set(pick(i), (m.get(pick(i)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const projects = counts((i) => i.project);
  const providers = counts((i) => i.provider);

  const scoped = items.filter((i) => {
    if (view.kind === "archived") return i.archived;
    if (i.archived) return false;
    if (view.kind === "favorites") return i.favorite;
    if (view.kind === "project") return i.project === view.value;
    if (view.kind === "provider") return i.provider === view.value;
    return true;
  });
  const q = query.trim().toLowerCase();
  // A search looks everywhere, whatever the sidebar says.
  const shown = q ? items.filter((i) => matches(i, q)) : scoped;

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
  const add = (item = blankItem()) =>
    guard(() => {
      if (view.kind === "health" || view.kind === "settings") setView({ kind: "all" });
      show({ mode: "edit", item, isNew: true });
    });

  const take = (text: string): boolean => {
    const r = readPaste(text);
    if (!r) return false;
    if ("env" in r) guard(() => setEnv(r.env));
    else add(r.item);
    return true;
  };

  useEffect(() => {
    void platform.takeCapture?.().then((text) => text && take(text));
  }, [platform]);

  useEffect(() => {
    const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea, select, [contenteditable]");
    const onPaste = (e: ClipboardEvent) => {
      if (typing() || document.querySelector("dialog[open]")) return;
      if (take(e.clipboardData?.getData("text/plain") ?? "")) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      } else if (e.key === "/" && !typing()) {
        e.preventDefault();
        search.current?.focus();
      } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && (document.activeElement === search.current || list.current?.contains(document.activeElement))) {
        const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>(".row-main") ?? [])];
        const at = rows.indexOf(document.activeElement as HTMLButtonElement);
        const next = at + (e.key === "ArrowDown" ? 1 : -1);
        e.preventDefault();
        if (next < 0) search.current?.focus();
        else rows[next]?.focus();
      }
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKey);
    };
  });

  const save = async (it: Item) => {
    const saved = await vault.save(it);
    show({ mode: "view", id: saved.id });
    if (q && !matches(saved, q)) setQuery("");
    toast(t.saved);
  };

  const current = pane.mode === "view" ? vault.get(pane.id) : undefined;
  const title = view.kind === "project" ? view.value : view.kind === "provider" ? getProvider(view.value).name : view.kind === "all" ? t.all : t[view.kind];
  const wide = view.kind === "health" || view.kind === "settings";
  const paneOpen = pane.mode === "edit" || !!current;

  const nav = (v: View, icon: React.ReactNode, label: string, n?: number, warn?: boolean) => (
    <button type="button" key={label} className="nav" aria-current={same(view, v) && !q ? "page" : undefined} onClick={() => go(v)}>
      {icon}
      <span>{label}</span>
      {!!n && <em className={warn ? "warn" : ""}>{n}</em>}
    </button>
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
        onCancel={() => guard(() => show(pane.isNew ? { mode: "none" } : { mode: "view", id: pane.item.id }))}
      />
    ) : current ? (
      <Detail
        key={current.id}
        item={current}
        onBack={() => show({ mode: "none" })}
        onEdit={() => show({ mode: "edit", item: current, isNew: false })}
        onPatch={(p) => void vault.save({ ...current, ...p })}
        onDelete={async () => {
          await vault.remove(current.id);
          show({ mode: "none" });
          toast(t.deleted);
        }}
      />
    ) : null;

  return (
    <div className={`shell ${wide ? "is-wide" : ""} ${paneOpen ? "pane-open" : ""}`}>
      <aside className="side">
        <div className="side-top"><span className="wordmark"><Logo size={26} />TokenBox</span></div>
        <nav>
          {nav({ kind: "all" }, <Icon.Keys />, t.all, live.length)}
          {nav({ kind: "favorites" }, <Icon.Star />, t.favorites, live.filter((i) => i.favorite).length)}
          {nav({ kind: "health" }, <Icon.Health />, t.health, troubled, true)}
          {nav({ kind: "archived" }, <Icon.Archive />, t.archived, items.length - live.length)}
          {projects.length > 0 && <h3>{t.projects}</h3>}
          {projects.map(([p, n]) => nav({ kind: "project", value: p }, <i className="proj" style={{ background: `oklch(0.68 0.13 ${hue(p)})` }} />, p, n))}
          {providers.length > 1 && <h3>{t.provider}</h3>}
          {providers.length > 1 && providers.map(([p, n]) => nav({ kind: "provider", value: p }, <ProviderLogo id={p} size={18} />, getProvider(p).name, n))}
        </nav>
        <div className="side-foot">
          <SyncBadge vault={vault} syncer={syncer} />
          {nav({ kind: "settings" }, <Icon.Settings />, t.settings)}
          <button type="button" className="nav" onClick={onLock}><Icon.Lock /><span>{t.lock}</span></button>
        </div>
      </aside>

      {wide ? (
        <section className="page">
          <MobileTop vault={vault} syncer={syncer} onLock={onLock} />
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
            <Settings vault={vault} onGone={onGone} onEnv={setEnv} />
          )}
        </section>
      ) : (
        <>
          <section className="list-col">
            <MobileTop vault={vault} syncer={syncer} onLock={onLock} />
            <div className="search">
              <Icon.Search />
              <input ref={search} type="search" value={query} placeholder={t.search} aria-label={t.search_short} onChange={(e) => setQuery(e.target.value)} spellCheck={false} autoComplete="off" />
              {!query && <kbd>/</kbd>}
            </div>
            <div className="list-head">
              <h1>{q ? t.search_short : title}</h1>
              <Button className="primary small" onClick={() => add()}><Icon.Plus />{t.add}</Button>
            </div>
            {shown.length ? (
              <ul className="rows" ref={list}>
                {shown.map((it) => (
                  <li key={it.id} className={current?.id === it.id ? "on" : ""}>
                    <button type="button" className="row-main" onClick={() => select(it.id)}>
                      <ProviderLogo id={it.provider} size={38} />
                      <span className="row-text">
                        <b>{it.title}{it.favorite && <Icon.Star className="fav" width={12} height={12} />}</b>
                        <span className={it.purpose ? "" : "faint"}>{it.purpose || t.no_purpose}</span>
                      </span>
                      <code>{it.secret.slice(-4)}</code>
                    </button>
                    <IconButton label={t.copy} className="row-copy" onClick={() => copy(it.secret)}><Icon.Copy /></IconButton>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty query={q ? query.trim() : ""} view={view} onAdd={() => add()} />
            )}
          </section>
          <section className="detail-col">{detail ?? (live.length > 0 && <div className="pick"><Logo size={40} /><p>{t.pick_one}</p></div>)}</section>
        </>
      )}

      <nav className="tabs">
        <button type="button" aria-current={!wide ? "page" : undefined} onClick={() => go({ kind: "all" })}><Icon.Key /><span>{t.keys}</span></button>
        <button type="button" aria-current={view.kind === "health" ? "page" : undefined} onClick={() => go({ kind: "health" })}>
          <Icon.Health />{troubled > 0 && <i className="dot" />}<span>{t.health}</span>
        </button>
        <button type="button" aria-current={view.kind === "settings" ? "page" : undefined} onClick={() => go({ kind: "settings" })}><Icon.Settings /><span>{t.settings}</span></button>
      </nav>

      {env && (
        <EnvImport
          lines={env}
          existing={new Set(items.map((i) => i.secret))}
          onClose={() => setEnv(null)}
          onSave={async (add) => {
            await vault.saveMany(add);
            setEnv(null);
            setView({ kind: "all" });
            toast(t.imported(add.length));
          }}
        />
      )}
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

function hue(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.codePointAt(0)!) % 360;
  return h;
}

/** Sync and lock live in the sidebar on wide screens and up here on narrow ones. */
function MobileTop({ vault, syncer, onLock }: { vault: Vault; syncer: Syncer; onLock: () => void }) {
  const { t, platform } = useApp();
  return (
    <div className="m-top">
      <span className="wordmark"><Logo size={24} />TokenBox</span>
      <SyncBadge vault={vault} syncer={syncer} compact={syncer.state === "synced" && !vault.pending} />
      {platform.openFull && <IconButton label={t.full_page} onClick={platform.openFull}><Icon.Expand /></IconButton>}
      <IconButton label={t.lock} onClick={onLock}><Icon.Lock /></IconButton>
    </div>
  );
}

function Empty({ query, view, onAdd }: { query: string; view: View; onAdd: () => void }) {
  const { t } = useApp();
  if (query) return <div className="empty"><h2>{t.no_match}</h2><p>{t.no_match_body(query)}</p></div>;
  if (view.kind === "archived") return <div className="empty"><p>{t.empty_archived}</p></div>;
  if (view.kind === "favorites") return <div className="empty"><p>{t.empty_favorites}</p></div>;
  return (
    <div className="empty first">
      <Logo size={48} />
      <h2>{t.empty_title}</h2>
      <p>{t.empty_body}</p>
      <Button className="primary" onClick={onAdd}><Icon.Plus />{t.paste_key}</Button>
    </div>
  );
}
