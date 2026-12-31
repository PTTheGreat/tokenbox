import { useEffect, useState } from "react";
import { fingerprint, getProvider } from "../core/providers";
import { daysUntil } from "../core/health";
import type { Item } from "../core/vault";
import { Icon } from "./icons";
import { ProviderAvatar, fmtDate, useApp } from "./parts";

function SecretRow({ label, value, onCopy, big }: { label: string; value: string; onCopy: () => void; big?: boolean }) {
  const { t } = useApp();
  const [show, setShow] = useState(false);
  useEffect(() => setShow(false), [value]);
  // Hide again automatically after 20s so a revealed key never lingers on screen.
  useEffect(() => {
    if (!show) return;
    const h = setTimeout(() => setShow(false), 20_000);
    return () => clearTimeout(h);
  }, [show]);
  return (
    <div className={"secret-row" + (big ? " big" : "")}>
      <div className="secret-label">{label}</div>
      <div className="secret-value mono" data-testid="secret-value">
        {show ? <span className="revealed">{value}</span> : <span className="dots">{"•".repeat(Math.min(24, Math.max(12, value.length / 3)))}</span>}
      </div>
      <div className="secret-actions">
        <button className="icon-btn" onClick={() => setShow(!show)} title={show ? t.hide : t.reveal} aria-label={show ? t.hide : t.reveal}>
          {show ? <Icon.EyeOff /> : <Icon.Eye />}
        </button>
        <button className="btn secondary small" onClick={onCopy}><Icon.Copy />{t.copy}</button>
      </div>
    </div>
  );
}

export function ItemDetail({
  item,
  onEdit,
  onDelete,
  onCopy,
  onToggle,
  onBack,
}: {
  item: Item;
  onEdit: () => void;
  onDelete: () => void;
  onCopy: (text: string, what: "secret" | "env" | "field") => void;
  onToggle: (patch: Partial<Pick<Item, "favorite" | "archived">>) => void;
  onBack?: () => void;
}) {
  const { t, lang } = useApp();
  const prov = getProvider(item.provider);
  const fp = fingerprint(item.secret);
  const exp = item.expiresAt ? daysUntil(item.expiresAt) : null;

  const meta: [string, string][] = [
    [t.f_project, item.project],
    [t.f_env, item.environment ? t.env[item.environment] : ""],
    [t.f_account, item.account],
    [t.f_baseurl, item.baseUrl || ""],
    [t.f_issued, fmtDate(item.issuedAt, lang)],
    [t.f_expires, item.expiresAt ? `${fmtDate(item.expiresAt, lang)} · ${exp! < 0 ? t.expired_ago(-exp!) : t.expires_in(exp!)}` : ""],
  ];

  return (
    <article className="detail">
      {onBack && <button className="link mobile-only" onClick={onBack}><Icon.Back />{t.all_items}</button>}
      <header className="detail-head">
        <ProviderAvatar id={item.provider} size={52} />
        <div className="grow">
          <h2>{item.title || t.untitled}</h2>
          <div className="muted small row gap-s">
            <span>{prov.name}</span>
            {item.environment && <span className={"env-badge " + item.environment}>{t.env[item.environment]}</span>}
            {exp !== null && exp < 0 && <span className="env-badge danger">{t.issue.expired}</span>}
          </div>
        </div>
        <div className="row gap-s">
          <button className="icon-btn" onClick={() => onToggle({ favorite: !item.favorite })} title={item.favorite ? t.unfavorite : t.favorite} aria-label={t.favorite}>
            <Icon.Star filled={item.favorite} className={item.favorite ? "star-on" : ""} />
          </button>
          <button className="btn secondary small" onClick={onEdit}><Icon.Edit />{t.edit}</button>
        </div>
      </header>

      {item.purpose && <p className="purpose">“{item.purpose}”</p>}

      <section className="panel">
        <SecretRow big label={t.f_secret} value={item.secret} onCopy={() => onCopy(item.secret, "secret")} />
        <div className="fp-row">
          <span className="secret-label">{t.fingerprint}</span>
          <code className="mono fp">{fp}</code>
          <span className="muted small">{t.fingerprint_hint}</span>
        </div>
        {item.fields.map((f) =>
          f.secret ? (
            <SecretRow key={f.id} label={f.label} value={f.value} onCopy={() => onCopy(f.value, "field")} />
          ) : (
            <div className="secret-row" key={f.id}>
              <div className="secret-label">{f.label}</div>
              <div className="secret-value mono">{f.value}</div>
              <div className="secret-actions">
                <button className="btn secondary small" onClick={() => onCopy(f.value, "field")}><Icon.Copy />{t.copy}</button>
              </div>
            </div>
          ),
        )}
      </section>

      <div className="action-bar">
        <button className="btn primary" onClick={() => onCopy(item.secret, "secret")}><Icon.Copy />{t.copy_secret}</button>
        <button className="btn secondary" onClick={() => onCopy(`${prov.env}=${item.secret}`, "env")}><code>.env</code>{t.copy_env}</button>
        {prov.console && (
          <a className="btn ghost" href={prov.console} target="_blank" rel="noopener noreferrer"><Icon.External />{t.open_console}</a>
        )}
      </div>

      <section className="panel meta">
        {meta.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="meta-row"><span>{k}</span><span className={k === t.f_baseurl ? "mono" : ""}>{v}</span></div>
        ))}
        {item.tags.length > 0 && (
          <div className="meta-row"><span>{t.f_tags}</span><span>{item.tags.map((x) => <span key={x} className="tag">{x}</span>)}</span></div>
        )}
        {item.notes && <div className="meta-row notes"><span>{t.f_notes}</span><span>{item.notes}</span></div>}
      </section>

      {item.history.length > 0 && (
        <section className="panel">
          <h3 className="panel-title">{t.history}</h3>
          {item.history.map((h, i) => (
            <div className="meta-row" key={i}>
              <span>{t.replaced_at} {fmtDate(h.replacedAt, lang)}</span>
              <code className="mono">{fingerprint(h.secret)}</code>
            </div>
          ))}
        </section>
      )}

      <footer className="detail-foot">
        <span className="muted small">
          {t.created} {fmtDate(item.createdAt, lang)} · {t.updated} {fmtDate(item.updatedAt, lang)} · {t.last_copied} {item.lastCopiedAt ? fmtDate(item.lastCopiedAt, lang) : t.never}
        </span>
        <span className="row gap-s">
          <button className="btn ghost small" onClick={() => onToggle({ archived: !item.archived })}><Icon.Archive />{item.archived ? t.unarchive : t.archive}</button>
          <button className="btn ghost small danger" onClick={onDelete}><Icon.Trash />{t.delete}</button>
        </span>
      </footer>
    </article>
  );
}
