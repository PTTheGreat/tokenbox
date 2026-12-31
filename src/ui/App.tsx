import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PROVIDERS, fingerprint, getProvider } from "../core/providers";
import { daysUntil } from "../core/health";
import { Vault, blankItem, type Item } from "../core/vault";
import { dicts, initialLang, type Lang } from "./i18n";
import { Icon } from "./icons";
import { ItemDetail } from "./ItemDetail";
import { ItemEditor } from "./ItemEditor";
import { LockScreen, Setup } from "./Onboarding";
import { HealthView, ImportDialog, SettingsView } from "./Panels";
import { AppCtx, ProviderAvatar, TrustBar, useApp } from "./parts";
import type { Platform } from "./platform";

type Phase = "loading" | "setup" | "locked" | "open";
type View = { kind: "all" } | { kind: "favorites" } | { kind: "archived" } | { kind: "health" } | { kind: "settings" } | { kind: "provider"; id: string };

export function App({ platform }: { platform: Platform }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [phase, setPhase] = useState<Phase>("loading");
  const [vault, setVault] = useState<Vault | null>(null);
  const [notice, setNotice] = useState<string>();
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const t = dicts[lang];

  const setLang = (l: Lang) => {
    localStorage.setItem("tb:lang", l);
    setLangState(l);
  };
  const toast = useCallback((m: string) => {
    setToastMsg(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 3200);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);

  useEffect(() => {
    (async () => {
      if (!(await Vault.exists(platform.storage))) return setPhase("setup");
      const raw = await platform.session?.load();
      if (raw) {
        try {
          const v = await Vault.resume(platform.storage, raw);
          setVault(v);
          return setPhase("open");
        } catch {
          await platform.session?.clear();
        }
      }
      setPhase("locked");
    })();
  }, [platform]);

  const lock = useCallback(
    (why?: string) => {
      vault?.lock();
      setVault(null);
      setNotice(why);
      void platform.session?.clear();
      setPhase("locked");
    },
    [vault, platform],
  );

  const opened = (v: Vault, raw?: Uint8Array) => {
    setVault(v);
    setNotice(undefined);
    if (v.settings.language !== lang && localStorage.getItem("tb:lang") === null) setLang(v.settings.language);
    if (raw && platform.session) void platform.session.save(raw, v.settings.autoLockMinutes).finally(() => raw.fill(0));
    setPhase("open");
  };

  const ctx = { t, lang, setLang, platform, toast };

  return (
    <AppCtx.Provider value={ctx}>
      {phase === "loading" && <div className="onboard"><Icon.Logo width={48} height={48} className="logo pulse" /></div>}
      {phase === "setup" && <Setup onReady={opened} onRestored={() => setPhase("locked")} />}
      {phase === "locked" && <LockScreen onUnlock={opened} notice={notice} />}
      {phase === "open" && vault && <Shell vault={vault} onLock={lock} onErased={() => { setVault(null); setPhase("setup"); }} />}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </AppCtx.Provider>
  );
}

function matches(it: Item, q: string) {
  if (!q) return true;
  const hay = [it.title, it.purpose, it.project, it.account, it.notes, it.tags.join(" "), getProvider(it.provider).name, fingerprint(it.secret)]
    .join(" ")
    .toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w) || it.secret.endsWith(w));
}

function Shell({ vault, onLock, onErased }: { vault: Vault; onLock: (why?: string) => void; onErased: () => void }) {
  const { t, platform, toast } = useApp();
  const [items, setItems] = useState<Item[]>(() => vault.list());
  const [view, setView] = useState<View>({ kind: "all" });
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ item: Item; isNew: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [importing, setImporting] = useState(false);
  const [, force] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const refresh = () => setItems(vault.list());

  // ----- auto-lock -----
  useEffect(() => {
    let last = Date.now();
    const bump = () => (last = Date.now());
    const evs = ["mousemove", "keydown", "pointerdown", "scroll", "touchstart"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const iv = setInterval(() => {
      if (Date.now() - last > vault.settings.autoLockMinutes * 60_000) onLock(t.autolocked);
    }, 5_000);
    const vis = () => {
      if (document.hidden && vault.settings.lockWhenHidden) onLock();
    };
    document.addEventListener("visibilitychange", vis);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(iv);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [vault, onLock, t]);

  // ----- keyboard shortcuts -----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); setView({ kind: "all" }); searchRef.current?.focus(); }
      if (mod && e.key.toLowerCase() === "l") { e.preventDefault(); onLock(); }
      if (mod && e.key.toLowerCase() === "n") { e.preventDefault(); startNew(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ----- capture from extension context menu -----
  useEffect(() => {
    platform.takePendingCapture?.().then((text) => {
      if (text) setEditing({ item: blankItem({ secret: text.trim() }), isNew: true });
    });
  }, [platform]);

  function startNew() {
    const provider = view.kind === "provider" ? view.id : "custom";
    setEditing({ item: blankItem({ provider, title: provider === "custom" ? "" : getProvider(provider).name }), isNew: true });
  }

  const filtered = useMemo(() => {
    let list = items;
    if (view.kind === "archived") list = list.filter((i) => i.archived);
    else list = list.filter((i) => !i.archived);
    if (view.kind === "favorites") list = list.filter((i) => i.favorite);
    if (view.kind === "provider") list = list.filter((i) => i.provider === view.id);
    return list.filter((i) => matches(i, q.trim()));
  }, [items, view, q]);

  const providerCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) if (!i.archived) m.set(i.provider, (m.get(i.provider) ?? 0) + 1);
    return PROVIDERS.filter((p) => m.has(p.id)).map((p) => [p, m.get(p.id)!] as const);
  }, [items]);

  const current = selected ? items.find((i) => i.id === selected) : undefined;
  const listView = view.kind !== "health" && view.kind !== "settings";

  async function copy(text: string, itemId?: string) {
    await platform.copy(text, vault.settings.clipboardSeconds);
    toast(vault.settings.clipboardSeconds ? t.clipboard_note(vault.settings.clipboardSeconds) : t.copied);
    if (itemId) {
      await vault.touch(itemId, { lastCopiedAt: new Date().toISOString() });
      refresh();
    }
  }

  const nav = (v: View) => {
    setView(v);
    setEditing(null);
    if (v.kind === "health" || v.kind === "settings") setSelected(null);
  };
  const navBtn = (v: View, icon: React.ReactNode, label: string, count?: number) => {
    const on = view.kind === v.kind && (v.kind !== "provider" || (view.kind === "provider" && view.id === v.id));
    return (
      <button className={"nav" + (on ? " on" : "")} onClick={() => nav(v)}>
        {icon}<span className="grow">{label}</span>{count !== undefined && <span className="count">{count}</span>}
      </button>
    );
  };

  const live = items.filter((i) => !i.archived);
  const expiringCount = live.filter((i) => i.expiresAt && daysUntil(i.expiresAt) <= 14).length;
  const mobileShowDetail = !!(current || editing);

  return (
    <div className={"shell" + (platform.compact ? " ext" : "") + (mobileShowDetail ? " show-detail" : "")}>
      <aside className="sidebar">
        <div className="sb-brand"><Icon.Logo width={28} height={28} className="logo" /><b>TokenBox</b></div>
        <nav>
          {navBtn({ kind: "all" }, <Icon.Grid />, t.all_items, live.length)}
          {navBtn({ kind: "favorites" }, <Icon.Star />, t.favorites, live.filter((i) => i.favorite).length)}
          {navBtn({ kind: "health" }, <Icon.Pulse />, t.health, expiringCount || undefined)}
          {navBtn({ kind: "archived" }, <Icon.Archive />, t.archived)}
          {providerCounts.length > 0 && <div className="nav-label">{t.providers}</div>}
          {providerCounts.map(([p, n]) => navBtn({ kind: "provider", id: p.id }, <ProviderAvatar id={p.id} size={18} />, p.name, n))}
        </nav>
        <div className="sb-foot">
          {platform.openFull && <button className="nav" onClick={platform.openFull}><Icon.External /><span className="grow">{t.ext_open_full}</span></button>}
          {navBtn({ kind: "settings" }, <Icon.Gear />, t.settings)}
          <button className="nav" onClick={() => onLock()}><Icon.Lock /><span className="grow">{t.lock}</span><kbd>⌘L</kbd></button>
          <TrustBar compact />
        </div>
      </aside>

      {listView ? (
        <section className="list-pane">
          <div className="list-head">
            <div className="search">
              <Icon.Search />
              <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} aria-label={t.search} />
              <kbd>⌘K</kbd>
            </div>
            <button className="btn primary icon-only-mobile" onClick={startNew} title={t.add_key}><Icon.Plus /><span>{t.new_item}</span></button>
          </div>
          <div className="list" role="list">
            {filtered.map((it) => {
              const exp = it.expiresAt ? daysUntil(it.expiresAt) : null;
              return (
                <button
                  role="listitem"
                  key={it.id}
                  className={"row-item" + (selected === it.id && !editing ? " on" : "")}
                  onClick={() => { setSelected(it.id); setEditing(null); }}
                >
                  <ProviderAvatar id={it.provider} />
                  <span className="ri-main">
                    <span className="ri-title">{it.title || t.untitled}{it.favorite && <Icon.Star filled width={12} height={12} className="star-on" />}</span>
                    <span className="ri-sub">{it.purpose || it.project || getProvider(it.provider).name}</span>
                  </span>
                  <span className="ri-side">
                    <code className="mono">…{it.secret.slice(-4)}</code>
                    {exp !== null && exp <= 14 && <span className={"dot " + (exp < 0 ? "red" : "amber")} />}
                    {it.environment === "prod" && <span className="env-badge prod tiny">{t.env.prod}</span>}
                  </span>
                </button>
              );
            })}
            {items.length === 0 && (
              <div className="empty">
                <div className="empty-art"><Icon.Key width={30} height={30} /></div>
                <h3>{t.empty_title}</h3>
                <p>{t.empty_body}</p>
                <button className="btn primary" onClick={startNew}><Icon.Plus />{t.add_key}</button>
                <button className="link" onClick={() => setImporting(true)}>{t.empty_import}</button>
              </div>
            )}
            {items.length > 0 && filtered.length === 0 && <p className="muted center pad">{t.no_results}</p>}
          </div>
        </section>
      ) : null}

      <main className={"detail-pane" + (listView ? "" : " wide")}>
        {view.kind === "health" && <HealthView items={items} onOpen={(id) => { setView({ kind: "all" }); setSelected(id); }} />}
        {view.kind === "settings" && (
          <SettingsView vault={vault} onChanged={() => force((x) => x + 1)} onErased={onErased} onImport={() => setImporting(true)} />
        )}
        {listView && editing && (
          <ItemEditor
            key={editing.item.id}
            initial={editing.item}
            isNew={editing.isNew}
            onCancel={() => setEditing(null)}
            onSave={async (it) => {
              const saved = await vault.save(it);
              refresh();
              setEditing(null);
              setSelected(saved.id);
              toast(t.saved);
            }}
          />
        )}
        {listView && !editing && current && (
          <ItemDetail
            item={current}
            onBack={() => setSelected(null)}
            onEdit={() => setEditing({ item: current, isNew: false })}
            onDelete={async () => {
              if (!confirm(t.delete_confirm)) return;
              await vault.remove(current.id);
              setSelected(null);
              refresh();
            }}
            onCopy={(text) => copy(text, current.id)}
            onToggle={async (patch) => {
              await vault.touch(current.id, patch);
              refresh();
            }}
          />
        )}
        {listView && !editing && !current && (
          <div className="placeholder">
            <Icon.Shield width={40} height={40} />
            <p>{t.select_item}</p>
          </div>
        )}
      </main>

      {importing && <ImportDialog vault={vault} onClose={() => setImporting(false)} onDone={() => { setImporting(false); refresh(); }} />}
    </div>
  );
}
