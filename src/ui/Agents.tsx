import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { changeComputer, connect, connected, disconnect, fitting, give, platformOf, type Connected, type Hello, type More, type Request, type Want } from "../core/computers";
import { matches } from "../core/find";
import { blankItem, platformName, variables, type Item } from "../core/items";
import type { Api } from "../core/api";
import type { Syncer } from "../core/sync";
import type { Vault } from "../core/vault";
import { Icon } from "./icons";
import { Button, Commands, Confirm, Dialog, ErrorNote, PlatformLogo, fmtDay, lastFour, useAction, useApp } from "./parts";

/** Which keys a computer may use. None to begin with: each one is a choice. */
function KeysFor({ title, name: called, items: given, go, vault, onGo, onClose }: { title: string; name: string; items: string[]; go: (n: number) => string; vault: Vault; onGo: (name: string, items: string[]) => Promise<void>; onClose: () => void }) {
  const { t } = useApp();
  const items = vault.items().filter((i) => !i.archived);
  const [name, setName] = useState(called);
  const [on, setOn] = useState(() => new Set(given.filter((id) => items.some((i) => i.id === id))));
  const [query, setQuery] = useState("");
  const a = useAction();
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((i) => matches(i, q)) : items;
  const all = shown.length > 0 && shown.every((i) => on.has(i.id));
  const set = (ids: string[], yes: boolean) => {
    const next = new Set(on);
    for (const id of ids) yes ? next.add(id) : next.delete(id);
    setOn(next);
  };
  const names = items.filter((i) => on.has(i.id)).map((i) => variables(i)[0].name);
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(() => onGo(name.trim() || called || t.ag_computer, [...on]));
        }}
      >
        <p className="muted">{t.ag_pick_b}</p>
        <label className="f"><span>{t.ag_name}</span><input value={name} maxLength={60} placeholder={t.ag_computer} onChange={(e) => setName(e.target.value)} /></label>
        {items.length > 8 && <label className="f"><input type="search" value={query} placeholder={t.search_hint} aria-label={t.search} spellCheck={false} onChange={(e) => setQuery(e.target.value)} /></label>}
        {items.length ? (
          <ul className="picks">
            {shown.length > 1 && (
              <li className="pick-all"><label><input type="checkbox" checked={all} onChange={() => set(shown.map((i) => i.id), !all)} /><span>{t.ag_all}</span></label></li>
            )}
            {shown.map((i) => (
              <li key={i.id}>
                <label>
                  <input type="checkbox" checked={on.has(i.id)} onChange={() => set([i.id], !on.has(i.id))} />
                  <PlatformLogo of={i} size={30} />
                  <span><b>{i.title}</b><code>{[platformName(i) !== i.title && platformName(i), lastFour(i.secret)].filter(Boolean).join(" · ")}</code></span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">{t.ag_empty}</p>
        )}
        {twice && <p className="hint">{t.ag_twice(twice)}</p>}
        <ErrorNote>{a.error}</ErrorNote>
        <footer>
          <Button onClick={onClose}>{t.cancel}</Button>
          <Button type="submit" className="primary" busy={a.busy} disabled={!on.size}>{go(on.size)}</Button>
        </footer>
      </form>
    </Dialog>
  );
}

/** Back to the tool that's waiting, on this same computer. */
async function handOver(api: Api, vault: Vault, syncer: Syncer, request: Hello, name: string, items: string[]) {
  const next = await connect(api, vault, request, name, items);
  // The other devices should hear of it. If that takes long, this one tells them the next time it's open.
  await Promise.race([syncer.run(), new Promise((ok) => setTimeout(ok, 4000))]);
  location.assign(next);
}

/** The terminal tool asked to be connected. Ends by sending the browser back to it. */
function Connect({ request, vault, syncer, onClose }: { request: Hello; vault: Vault; syncer: Syncer; onClose: () => void }) {
  const { t, platform } = useApp();
  return (
    <KeysFor
      title={t.ag_pick_t}
      name={request.name}
      items={vault.computers().find((c) => c.name === request.name)?.items ?? []}
      go={t.ag_go}
      vault={vault}
      onClose={onClose}
      onGo={(name, items) => handOver(platform.api, vault, syncer, request, name, items)}
    />
  );
}

/** An agent needs a key. One is picked, or saved on the spot, and it goes on working. */
function Give({ request, saved, vault, syncer, onNew, onClose }: { request: (Hello | More) & { want: Want }; saved: string; vault: Vault; syncer: Syncer; onNew: (item: Item) => void; onClose: () => void }) {
  const { t, platform } = useApp();
  useSyncExternalStore(vault.subscribe, () => vault.version);
  const { what, why, who = "" } = request.want;
  const items = vault.items().filter((i) => !i.archived);
  const fit = fitting(items, what);
  const [picked, setPicked] = useState(saved);
  const [query, setQuery] = useState("");
  const [done, setDone] = useState(false);
  const a = useAction();
  const on = items.find((i) => i.id === picked) ?? fit[0];
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((i) => matches(i, q)) : [...fit, ...items.filter((i) => !fit.includes(i))];
  const agent = who || t.ag_agent;
  const p = platformOf(what);
  const make = () => onNew(blankItem(p ? { provider: p.id } : /^[A-Z][A-Z0-9_]+$/.test(what) ? { env: what } : { service: what }));
  if (done)
    return (
      <Dialog title={t.ag_given_t} onClose={onClose}>
        <p className="muted">{t.ag_given_b(agent)}</p>
        <footer><Button className="primary" onClick={onClose}>{t.ag_given_ok}</Button></footer>
      </Dialog>
    );
  return (
    <Dialog title={t.ag_ask_t(agent)} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!on) return make();
          void a.run(async () => {
            if (!("id" in request)) return handOver(platform.api, vault, syncer, request, request.name || t.ag_computer, [on.id]);
            // It may have been connected on another device, or in another browser, just now.
            if (!vault.computers().some((c) => c.id === request.id)) await syncer.run();
            await give(platform.api, vault, request.id, on.id);
            void syncer.run();
            setDone(true);
          });
        }}
      >
        <blockquote className="want"><b>{what}</b>{why && <p>{why}</p>}</blockquote>
        {!fit.length && <p className="hint">{items.length ? t.ag_ask_none(what) : t.ag_ask_empty}</p>}
        {items.length > 8 && <label className="f"><input type="search" value={query} placeholder={t.search_hint} aria-label={t.search} spellCheck={false} onChange={(e) => setQuery(e.target.value)} /></label>}
        {items.length > 0 && (
          <ul className="picks">
            {shown.map((i) => (
              <li key={i.id}>
                <label>
                  <input type="radio" name="key" checked={i === on} onChange={() => setPicked(i.id)} />
                  <PlatformLogo of={i} size={30} />
                  <span><b>{i.title}</b><code>{[platformName(i) !== i.title && platformName(i), lastFour(i.secret)].filter(Boolean).join(" · ")}</code></span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{"id" in request ? t.ag_ask_note : t.ag_ask_first}</p>
        <ErrorNote>{a.error}</ErrorNote>
        <footer>
          {!on && p?.console && <a className="btn" href={p.console} target="_blank" rel="noreferrer">{t.ag_ask_make(p.name)}<Icon.External width={15} height={15} /></a>}
          <Button className={on ? "ghost" : "primary"} onClick={make}>{t.ag_ask_new}</Button>
          {on && <Button type="submit" className="primary" busy={a.busy}>{t.ag_ask_go}</Button>}
        </footer>
      </form>
    </Dialog>
  );
}

/** What the page was opened for. `saved` is the key that was just put in the vault for it. */
export function Asked({ request, ...rest }: { request: Request; saved: string; vault: Vault; syncer: Syncer; onNew: (item: Item) => void; onClose: () => void }) {
  const { want } = request;
  return want ? <Give request={{ ...request, want }} {...rest} /> : <Connect request={request as Hello} {...rest} />;
}

/** In Settings: the computers that may use keys, and how to add one. */
export function Agents({ vault }: { vault: Vault }) {
  const { t, lang, platform, toast } = useApp();
  const [list, setList] = useState<Connected[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [change, setChange] = useState<Connected | null>(null);
  const [cut, setCut] = useState<Connected | null>(null);
  const a = useAction();
  const load = useCallback(() => connected(platform.api, vault).then(setList, () => setOffline(true)), [platform, vault]);
  useEffect(() => void load(), [load]);
  const there = new Set(vault.items().filter((i) => !i.archived).map((i) => i.id));
  return (
    <section className="group">
      <h2>{t.ag_t}</h2>
      <div className="card set">
        <div className="set-row"><div><b>{t.ag_use}</b><p>{offline ? t.need_network : t.ag_use_b}</p></div></div>
        {list?.map((c) => (
          <div className="set-row sub" key={c.id}>
            <span className="pk"><Icon.Terminal /></span>
            <div><b>{c.name}</b><p>{t.ag_keys(c.items.filter((id) => there.has(id)).length)} · {c.lastUsedAt ? t.pk_used(fmtDay(c.lastUsedAt, lang, t)) : t.ag_never}</p></div>
            <Button className="small" onClick={() => setChange(c)}>{t.ag_change}</Button>
            <Button className="small ghost" onClick={() => setCut(c)}>{t.ag_cut}</Button>
          </div>
        ))}
        {list && (
          <div className="set-row stack">
            <p>{list.length ? t.ag_how_more : t.ag_how}</p>
            <Commands />
          </div>
        )}
      </div>

      {change && (
        <KeysFor
          title={t.ag_change_t(change.name)}
          name={change.name}
          items={change.items}
          go={t.ag_save}
          vault={vault}
          onClose={() => setChange(null)}
          onGo={async (name, items) => {
            await changeComputer(platform.api, vault, change, name, items);
            setChange(null);
            toast(t.ag_changed);
            await load();
          }}
        />
      )}
      {cut && (
        <Confirm title={t.ag_cut_t(cut.name)} body={t.ag_cut_b} go={t.ag_cut} danger busy={a.busy} error={a.error} onClose={() => setCut(null)}
          onGo={() => void a.run(async () => {
            await disconnect(platform.api, vault, cut.id);
            setCut(null);
            await load();
          })} />
      )}
    </section>
  );
}
