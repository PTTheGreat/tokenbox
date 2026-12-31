import { useEffect, useState } from "react";
import { daysUntil } from "../core/health";
import { isUnnamed, platformName, toDotenv, variables, type Item } from "../core/items";
import { getProvider } from "../core/providers";
import { Icon } from "./icons";
import { Button, Confirm, IconButton, PlatformLogo, fmtDate, maskKey, useApp } from "./parts";

function SecretLine({ value, id, small }: { value: string; id: string; small?: boolean }) {
  const { t, copy } = useApp();
  const [show, setShow] = useState(false);
  // Don't leave a key on screen when someone walks off.
  useEffect(() => {
    if (!show) return;
    const timer = setTimeout(() => setShow(false), 30_000);
    return () => clearTimeout(timer);
  }, [show]);
  return (
    <div className={small ? "key-line small" : "key-line"}>
      <code data-testid={small ? undefined : "secret"}>{show ? value : maskKey(value, small ? 4 : 8)}</code>
      <IconButton label={show ? t.hide : t.show} onClick={() => setShow(!show)}>{show ? <Icon.EyeOff /> : <Icon.Eye />}</IconButton>
      {small ? (
        <IconButton label={t.copy} onClick={() => void copy(value, id)}><Icon.Copy /></IconButton>
      ) : (
        <Button className="primary" onClick={() => void copy(value, id)}><Icon.Copy />{t.copy}</Button>
      )}
    </div>
  );
}

export function Detail({ item: it, onBack, onEdit, onTag, onPatch, onDelete }: { item: Item; onBack: () => void; onEdit: () => void; onTag: (tag: string) => void; onPatch: (p: Partial<Item>) => void; onDelete: () => Promise<void> }) {
  const { t, lang, copy } = useApp();
  const [confirm, setConfirm] = useState(false);
  const p = getProvider(it.provider);
  const platform = platformName(it);
  const left = it.expiresAt ? daysUntil(it.expiresAt) : null;
  const manage = it.url || p?.console;
  const vars = variables(it);

  const facts: [string, React.ReactNode][] = [];
  if (it.account) facts.push([t.account, it.account]);
  if (it.issuedAt) facts.push([t.issued, fmtDate(it.issuedAt, lang)]);
  if (it.expiresAt) facts.push([t.expires, <>{fmtDate(it.expiresAt, lang)}{left !== null && left <= 14 && <span className={left < 0 ? "bad" : "warn"}> {left < 0 ? t.days_over(-left) : t.days_left(left)}</span>}</>]);
  const base = it.baseUrl || p?.baseUrl;
  if (base) facts.push([t.base_url, <button type="button" className="copyable" onClick={() => void copy(base)}><code>{base}</code><Icon.Copy width={14} height={14} /></button>]);

  return (
    <article className="detail">
      <header className="d-bar">
        <IconButton label={t.back} className="only-narrow" onClick={onBack}><Icon.Back /></IconButton>
        <span className="grow" />
        <IconButton label={it.favorite ? t.unfavorite : t.favorite} aria-pressed={it.favorite} onClick={() => onPatch({ favorite: !it.favorite })}><Icon.Star className={it.favorite ? "fav" : ""} /></IconButton>
        <IconButton label={it.archived ? t.unarchive : t.archive} aria-pressed={it.archived} onClick={() => onPatch({ archived: !it.archived })}><Icon.Archive /></IconButton>
        <IconButton label={t.delete} onClick={() => setConfirm(true)}><Icon.Trash /></IconButton>
        <Button className="small" onClick={onEdit}><Icon.Edit />{t.edit}</Button>
      </header>

      <div className="d-head">
        <PlatformLogo of={it} size={52} />
        <div>
          <h2>{it.title}</h2>
          <p>
            {platform && platform !== it.title && <span>{platform}</span>}
            {manage && <a href={manage} target="_blank" rel="noreferrer">{t.console}<Icon.External width={13} height={13} /></a>}
          </p>
        </div>
      </div>
      {isUnnamed(it) && <button type="button" className="ask" onClick={onEdit}><Icon.Edit width={16} height={16} />{t.add_purpose}</button>}
      {it.tags.length > 0 && <div className="picker">{it.tags.map((x) => <button type="button" className="tag" key={x} onClick={() => onTag(x)}>{x}</button>)}</div>}

      <SecretLine value={it.secret} id={it.id} />
      {it.fields.map((f) => (
        <div className="xfield" key={f.id}>
          <span>{f.label}</span>
          {f.secret ? <SecretLine small value={f.value} id={it.id} /> : <button type="button" className="copyable" onClick={() => void copy(f.value, it.id)}><code>{f.value}</code><Icon.Copy width={14} height={14} /></button>}
        </div>
      ))}
      <button type="button" className="quiet env-copy" onClick={() => void copy(toDotenv(vars), it.id)}><Icon.Copy width={14} height={14} />{t.copy_env} <code>{vars.map((v) => v.name).join(", ")}</code></button>

      {facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {it.notes && <section><h3>{t.notes}</h3><p className="notes">{it.notes}</p></section>}
      {it.history.length > 0 && (
        <section>
          <h3>{t.history}</h3>
          {it.history.map((h) => (
            <div className="xfield" key={h.replacedAt + h.secret.slice(-4)}>
              <span>{t.replaced_on(fmtDate(h.replacedAt, lang))}</span>
              <SecretLine small value={h.secret} id={it.id} />
            </div>
          ))}
        </section>
      )}
      <p className="d-foot">{t.updated(fmtDate(it.updatedAt, lang))}</p>

      {confirm && <Confirm title={t.delete_title(it.title)} body={t.delete_body} go={t.delete} danger onGo={() => void onDelete()} onClose={() => setConfirm(false)} />}
    </article>
  );
}
