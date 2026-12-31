import { useMemo, useState } from "react";
import { PROVIDERS, detectKey, getProvider } from "../core/providers";
import { uuid } from "../core/crypto";
import type { Environment, Item } from "../core/vault";
import { Icon } from "./icons";
import { ProviderAvatar, useApp } from "./parts";

export function ItemEditor({
  initial,
  isNew,
  onSave,
  onCancel,
}: {
  initial: Item;
  isNew: boolean;
  onSave: (it: Item) => void;
  onCancel: () => void;
}) {
  const { t, lang } = useApp();
  const [it, setIt] = useState<Item>(() => structuredClone(initial));
  const [providerTouched, setProviderTouched] = useState(!isNew);
  const [showSecret, setShowSecret] = useState(isNew);
  const [tags, setTags] = useState(initial.tags.join(", "));
  const set = <K extends keyof Item>(k: K, v: Item[K]) => setIt((p) => ({ ...p, [k]: v }));

  const detection = useMemo(() => (it.secret ? detectKey(it.secret) : null), [it.secret]);

  function onSecret(v: string) {
    const secret = v.trim();
    setIt((p) => {
      const next = { ...p, secret };
      const d = detectKey(secret);
      if (!providerTouched && d.providers.length) {
        next.provider = d.providers[0];
        const prov = getProvider(d.providers[0]);
        if (!p.title || PROVIDERS.some((x) => p.title.startsWith(x.name))) {
          next.title = prov.name + (d.label ? ` · ${d.label}` : "");
        }
      }
      return next;
    });
  }

  function pickProvider(id: string) {
    setProviderTouched(true);
    setIt((p) => {
      const prov = getProvider(id);
      const titleIsAuto = !p.title || PROVIDERS.some((x) => p.title.startsWith(x.name));
      return { ...p, provider: id, title: titleIsAuto && id !== "custom" ? prov.name : p.title };
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const clean: Item = {
      ...it,
      title: it.title.trim() || getProvider(it.provider).name,
      tags: tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
      fields: it.fields.filter((f) => f.label.trim() || f.value.trim()),
    };
    onSave(clean);
  }

  const prov = getProvider(it.provider);
  const candidates = detection?.providers ?? [];

  return (
    <form className="editor" onSubmit={submit} autoComplete="off">
      <header className="detail-head">
        <ProviderAvatar id={it.provider} size={48} />
        <div className="grow">
          <input
            className="title-input"
            value={it.title}
            placeholder={t.untitled}
            onChange={(e) => set("title", e.target.value)}
            aria-label={t.f_title}
          />
          <div className="muted small">{prov.name}</div>
        </div>
      </header>

      <section className="panel">
        <label className="field">
          <span>{t.f_secret}</span>
          <div className="pw-input">
            <input
              className="mono"
              type={showSecret ? "text" : "password"}
              value={it.secret}
              autoFocus={isNew}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              placeholder={isNew ? t.quick_add_title + "…" : ""}
              onChange={(e) => onSecret(e.target.value)}
            />
            <button type="button" className="icon-btn" onClick={() => setShowSecret(!showSecret)} aria-label={showSecret ? t.hide : t.reveal}>
              {showSecret ? <Icon.EyeOff /> : <Icon.Eye />}
            </button>
          </div>
        </label>
        {isNew && !it.secret && <p className="hint"><Icon.Shield width={14} height={14} />{t.quick_add_hint}</p>}
        {it.secret && (
          <div className="detect">
            {candidates.length === 0 ? (
              <span className="muted">{t.unknown_format}</span>
            ) : (
              <>
                <span className="muted">{candidates.length === 1 ? t.detected : t.maybe}</span>
                {candidates.map((id) => (
                  <button type="button" key={id} className={"chip" + (it.provider === id ? " on" : "")} onClick={() => pickProvider(id)}>
                    <ProviderAvatar id={id} size={16} />
                    {getProvider(id).name}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
        <label className="field">
          <span>{t.f_provider}</span>
          <select value={it.provider} onChange={(e) => pickProvider(e.target.value)}>
            {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t.f_purpose}</span>
          <input value={it.purpose} placeholder={t.f_purpose_ph} onChange={(e) => set("purpose", e.target.value)} />
        </label>
      </section>

      <section className="panel grid2">
        <label className="field">
          <span>{t.f_project}</span>
          <input value={it.project} onChange={(e) => set("project", e.target.value)} />
        </label>
        <label className="field">
          <span>{t.f_env}</span>
          <select value={it.environment} onChange={(e) => set("environment", e.target.value as Environment)}>
            {(["", "dev", "staging", "prod"] as const).map((k) => <option key={k} value={k}>{t.env[k]}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t.f_account}</span>
          <input value={it.account} placeholder={t.f_account_ph} onChange={(e) => set("account", e.target.value)} />
        </label>
        <label className="field">
          <span>{t.f_baseurl}</span>
          <input className="mono" value={it.baseUrl} placeholder={prov.baseUrl ?? "https://"} onChange={(e) => set("baseUrl", e.target.value)} />
        </label>
        <label className="field">
          <span>{t.f_issued}</span>
          <input type="date" value={it.issuedAt ?? ""} onChange={(e) => set("issuedAt", e.target.value || undefined)} lang={lang} />
        </label>
        <label className="field">
          <span>{t.f_expires}</span>
          <input type="date" value={it.expiresAt ?? ""} onChange={(e) => set("expiresAt", e.target.value || undefined)} lang={lang} />
        </label>
        <label className="field span2">
          <span>{t.f_tags}</span>
          <input value={tags} placeholder={t.f_tags_ph} onChange={(e) => setTags(e.target.value)} />
        </label>
      </section>

      <section className="panel">
        <div className="field-head">
          <span>{t.f_fields}</span>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => set("fields", [...it.fields, { id: uuid(), label: "", value: "", secret: false }])}
          >
            <Icon.Plus />{t.add_field}
          </button>
        </div>
        {it.fields.map((f, i) => (
          <div className="extra-field" key={f.id}>
            <input
              placeholder={t.field_label}
              value={f.label}
              onChange={(e) => set("fields", it.fields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
            />
            <input
              className="mono"
              type={f.secret ? "password" : "text"}
              value={f.value}
              autoComplete="off"
              onChange={(e) => set("fields", it.fields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
            />
            <label className="check small">
              <input
                type="checkbox"
                checked={f.secret}
                onChange={(e) => set("fields", it.fields.map((x, j) => (j === i ? { ...x, secret: e.target.checked } : x)))}
              />
              <span>{t.field_secret}</span>
            </label>
            <button type="button" className="icon-btn" onClick={() => set("fields", it.fields.filter((_, j) => j !== i))} aria-label={t.delete}>
              <Icon.Trash />
            </button>
          </div>
        ))}
        <label className="field">
          <span>{t.f_notes}</span>
          <textarea rows={3} value={it.notes} onChange={(e) => set("notes", e.target.value)} />
        </label>
      </section>

      <footer className="editor-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>{t.cancel}</button>
        <button className="btn primary" disabled={!it.secret}>{t.save}</button>
      </footer>
    </form>
  );
}
