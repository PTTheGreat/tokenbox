import { useEffect, useState } from "react";
import { daysUntil } from "../core/health";
import type { Item } from "../core/items";
import { getProvider } from "../core/providers";
import { Icon } from "./icons";
import { Button, Confirm, IconButton, ProviderLogo, fmtDate, maskKey, useApp } from "./parts";

const envLine = (it: Item) => `${getProvider(it.provider).env}=${/[\s#"'$`\\]/.test(it.secret) ? JSON.stringify(it.secret) : it.secret}`;

function SecretLine({ value, small }: { value: string; small?: boolean }) {
  const { t, copy } = useApp();
  const [show, setShow] = useState(false);
  // Don't leave a key on screen when someone walks off.
  useEffect(() => {
    if (!show) return;
    const id = setTimeout(() => setShow(false), 30_000);
    return () => clearTimeout(id);
  }, [show]);
  return (
    <div className={small ? "key-line small" : "key-line"}>
      <code data-testid={small ? undefined : "secret"}>{show ? value : maskKey(value, small ? 4 : 8)}</code>
      <IconButton label={show ? t.hide : t.show} onClick={() => setShow(!show)}>{show ? <Icon.EyeOff /> : <Icon.Eye />}</IconButton>
      {small ? (
        <IconButton label={t.copy} onClick={() => copy(value)}><Icon.Copy /></IconButton>
      ) : (
        <Button className="primary" onClick={() => copy(value)}><Icon.Copy />{t.copy}</Button>
      )}
    </div>
  );
}

export function Detail({ item: it, onBack, onEdit, onPatch, onDelete }: { item: Item; onBack: () => void; onEdit: () => void; onPatch: (p: Partial<Item>) => void; onDelete: () => Promise<void> }) {
  const { t, lang, copy } = useApp();
  const [confirm, setConfirm] = useState(false);
  const p = getProvider(it.provider);
  const left = it.expiresAt ? daysUntil(it.expiresAt) : null;

  const facts: [string, React.ReactNode][] = [];
  if (it.project) facts.push([t.project, it.project]);
  if (it.environment) facts.push([t.environment, <span className={`envtag ${it.environment}`}>{t.env[it.environment]}</span>]);
  if (it.account) facts.push([t.account, it.account]);
  if (it.issuedAt) facts.push([t.issued, fmtDate(it.issuedAt, lang)]);
  if (it.expiresAt) facts.push([t.expires, <>{fmtDate(it.expiresAt, lang)}{left !== null && left <= 14 && <span className={left < 0 ? "bad" : "warn"}> {left < 0 ? t.days_over(-left) : t.days_left(left)}</span>}</>]);
  const url = it.baseUrl || p.baseUrl;
  if (url) facts.push([t.base_url, <button type="button" className="copyable" onClick={() => copy(url)}><code>{url}</code><Icon.Copy width={14} height={14} /></button>]);
  if (it.tags.length) facts.push([t.tags, <span className="tags">{it.tags.map((x) => <span key={x}>{x}</span>)}</span>]);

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
        <ProviderLogo id={it.provider} size={52} />
        <div>
          <h2>{it.title}</h2>
          <p>{it.provider !== "custom" && <span>{p.name}</span>}{p.console && <a href={p.console} target="_blank" rel="noreferrer">{t.console}<Icon.External width={13} height={13} /></a>}</p>
        </div>
      </div>

      {it.purpose ? <p className="d-purpose">{it.purpose}</p> : <button type="button" className="d-purpose ask" onClick={onEdit}>{t.add_purpose}</button>}

      <SecretLine value={it.secret} />
      <button type="button" className="quiet env-copy" onClick={() => copy(envLine(it))}><Icon.Copy width={14} height={14} />{t.copy_env} <code>{p.env}=…</code></button>

      {facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}

      {it.fields.length > 0 && (
        <section>
          <h3>{t.extra}</h3>
          {it.fields.map((f) => (
            <div className="xfield" key={f.id}>
              <span>{f.label}</span>
              {f.secret ? <SecretLine small value={f.value} /> : <button type="button" className="copyable" onClick={() => copy(f.value)}><code>{f.value}</code><Icon.Copy width={14} height={14} /></button>}
            </div>
          ))}
        </section>
      )}
      {it.notes && <section><h3>{t.notes}</h3><p className="notes">{it.notes}</p></section>}
      {it.history.length > 0 && (
        <section>
          <h3>{t.history}</h3>
          {it.history.map((h) => (
            <div className="xfield" key={h.replacedAt + h.secret.slice(-4)}>
              <span>{t.replaced_on(fmtDate(h.replacedAt, lang))}</span>
              <SecretLine small value={h.secret} />
            </div>
          ))}
        </section>
      )}
      <p className="d-foot">{t.updated(fmtDate(it.updatedAt, lang))}</p>

      {confirm && <Confirm title={t.delete_title(it.title)} body={t.delete_body} go={t.delete} danger onGo={() => void onDelete()} onClose={() => setConfirm(false)} />}
    </article>
  );
}
