import { useMemo, useState } from "react";
import type { Line } from "../core/capture";
import { blankItem, platformName, variables, type Item } from "../core/items";
import { KINDS, PROVIDERS, detectKey, getProvider, parseDotenv } from "../core/providers";
import { Icon } from "./icons";
import { Button, IconButton, NOT_A_PASSWORD, PlatformLogo, TagPicker, knownTags, useApp } from "./parts";

/** Marks "another platform" in the list, while its name is being typed. */
const OTHER = "+";

export function Editor({ initial, isNew, others, onDirty, onEnv, onSave, onCancel }: {
  initial: Item;
  isNew: boolean;
  others: Item[];
  onDirty: () => void;
  onEnv: (lines: Line[]) => void;
  onSave: (it: Item) => Promise<void>;
  onCancel: () => void;
}) {
  const { t, lang, platform } = useApp();
  // A title that only repeats the platform isn't an answer yet, so ask again.
  const [it, setIt] = useState<Item>(() => ({ ...structuredClone(initial), title: initial.title === platformName(initial) ? "" : initial.title }));
  const [picked, setPicked] = useState(!isNew);
  const [naming, setNaming] = useState(false);
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const patch = (p: Partial<Item>) => {
    onDirty();
    setIt((old) => ({ ...old, ...p }));
  };

  const found = useMemo(() => detectKey(it.secret).providers, [it.secret]);
  const twin = it.secret ? others.find((o) => o.id !== it.id && o.secret === it.secret) : undefined;
  const mine = useMemo(() => [...new Set(others.filter((o) => !getProvider(o.provider)).map((o) => o.service).filter(Boolean))], [others]);
  const tags = useMemo(() => knownTags(others, t), [others, t]);
  const prov = getProvider(it.provider);
  const lines = it.secret.includes("\n");

  const setSecret = (raw: string) => {
    const secret = raw.trim();
    const [guess] = detectKey(secret).providers;
    patch(picked || !guess ? { secret } : { secret, provider: guess, service: "" });
  };
  /** True when it was a whole .env file and has been handed over to the import dialog. */
  const takeEnv = (text: string) => {
    const env = parseDotenv(text).filter((l) => l.value.length >= 8);
    if (!isNew || env.length < 2 || text.startsWith("-----BEGIN")) return false;
    onEnv(env);
    return true;
  };
  const pick = (value: string) => {
    setPicked(true);
    setNaming(value === OTHER);
    if (value === OTHER) patch({ provider: "", service: "" });
    else if (value.startsWith("=")) patch({ provider: "", service: value.slice(1) });
    else patch({ provider: value, service: "" });
  };
  const setField = (i: number, p: Partial<Item["fields"][number]>) => patch({ fields: it.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!it.secret || saving) return;
    setSaving(true);
    const service = it.service.trim();
    await onSave({
      ...it,
      service,
      title: it.title.trim() || platformName({ ...it, service }) || it.env || t.key,
      env: it.env.trim() === prov?.env ? "" : it.env.trim(),
      fields: it.fields.filter((f) => f.label.trim() || f.value.trim()),
    }).finally(() => setSaving(false));
  };
  const hasMore = !isNew && !!(it.account || it.baseUrl || it.expiresAt || it.notes || it.fields.length);
  const secretProps = { value: it.secret, placeholder: t.key_ph, "aria-label": t.key, autoFocus: isNew && !it.secret, ...NOT_A_PASSWORD };

  return (
    <form className="detail editor" onSubmit={submit} autoComplete="off">
      <header className="d-bar">
        <IconButton label={t.back} className="only-narrow" onClick={onCancel}><Icon.Back /></IconButton>
        <h2 className="grow">{isNew ? t.new_key : t.edit_key}</h2>
        <Button className="small wide-only" onClick={onCancel}>{t.cancel}</Button>
        <Button type="submit" className="primary small" busy={saving} disabled={!it.secret}>{t.save}</Button>
      </header>

      <div className="paste">
        <PlatformLogo of={it} size={44} />
        {lines ? (
          <textarea className={show ? "" : "masked"} rows={4} {...secretProps} onChange={(e) => patch({ secret: e.target.value })} />
        ) : (
          <input
            type={show || !it.secret ? "text" : "password"}
            {...secretProps}
            onChange={(e) => setSecret(e.target.value)}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text/plain").trim();
              // An input would fold a key file into one line.
              if (takeEnv(text)) e.preventDefault();
              else if (text.includes("\n")) (e.preventDefault(), patch({ secret: text }));
            }}
          />
        )}
        {!it.secret && platform.kind === "web" && (
          <Button className="small" onClick={() => void navigator.clipboard.readText().then((text) => takeEnv(text) || setSecret(text), () => {})}>{t.paste}</Button>
        )}
        {it.secret && <IconButton label={show ? t.hide : t.show} onClick={() => setShow(!show)}>{show ? <Icon.EyeOff /> : <Icon.Eye />}</IconButton>}
      </div>
      {isNew && found.length > 1 && (
        <div className="found">
          <span className="muted">{t.could_be}</span>
          {found.map((id) => <button type="button" key={id} className="tag" aria-pressed={it.provider === id} onClick={() => pick(id)}>{getProvider(id)!.name}</button>)}
        </div>
      )}
      {!isNew && <p className="hint">{t.replace_note}</p>}
      {twin && <p className="hint warn">{t.already_have(twin.title)}</p>}

      <label className="f big">
        <span>{t.what_for}</span>
        <input value={it.title} placeholder={t.what_for_ph} autoFocus={isNew && !!it.secret} onChange={(e) => patch({ title: e.target.value })} />
      </label>
      <div className="f">
        <span>{t.tags}</span>
        <TagPicker value={it.tags} known={tags} onChange={(v) => patch({ tags: v })} />
      </div>
      <div className="f">
        <label htmlFor="platform">{t.platform}</label>
        <div className="f-row">
          <select id="platform" value={naming ? OTHER : prov ? it.provider : it.service ? `=${it.service}` : ""} onChange={(e) => pick(e.target.value)}>
            {!prov && !it.service && !naming && <option value="" disabled>…</option>}
            {it.service && !mine.includes(it.service) && !naming && <option value={`=${it.service}`}>{it.service}</option>}
            {mine.length > 0 && <optgroup label={t.mine}>{mine.map((s) => <option key={s} value={`=${s}`}>{s}</option>)}</optgroup>}
            <option value={OTHER}>{t.other}</option>
            {KINDS.map((k) => (
              <optgroup key={k} label={t.kind[k]}>{PROVIDERS.filter((p) => p.kind === k).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            ))}
          </select>
          {naming && <input autoFocus value={it.service} placeholder={t.other_ph} aria-label={t.other_ph} onChange={(e) => patch({ service: e.target.value })} />}
        </div>
      </div>

      <details className="more" open={hasMore || undefined}>
        <summary>{t.more}<Icon.Down /></summary>
        {it.fields.length > 0 && <span className="f-title">{t.extra}</span>}
        {it.fields.map((f, i) => (
          <div className="fx" key={f.id}>
            <input placeholder={t.field_name} aria-label={t.field_name} value={f.label} onChange={(e) => setField(i, { label: e.target.value })} />
            <input className="mono" placeholder={t.field_value} aria-label={t.field_value} type={f.secret ? "password" : "text"} {...NOT_A_PASSWORD} value={f.value} onChange={(e) => setField(i, { value: e.target.value })} />
            <IconButton label={t.secret} aria-pressed={f.secret} onClick={() => setField(i, { secret: !f.secret })}>{f.secret ? <Icon.EyeOff /> : <Icon.Eye />}</IconButton>
            <IconButton label={t.delete} onClick={() => patch({ fields: it.fields.filter((_, j) => j !== i) })}><Icon.Close /></IconButton>
          </div>
        ))}
        <Button className="small" onClick={() => patch({ fields: [...it.fields, { id: blankItem().id, label: "", value: "", secret: true }] })}><Icon.Plus />{t.add_field}</Button>
        <div className="f2">
          <label className="f"><span>{t.env_name}</span><input className="mono" value={it.env} placeholder={variables({ ...it, env: "" })[0].name} spellCheck={false} onChange={(e) => patch({ env: e.target.value })} /></label>
          <label className="f"><span>{t.base_url}</span><input className="mono" value={it.baseUrl} placeholder={prov?.baseUrl ?? "https://"} spellCheck={false} onChange={(e) => patch({ baseUrl: e.target.value })} /></label>
          <label className="f"><span>{t.account}</span><input value={it.account} placeholder={t.account_ph} onChange={(e) => patch({ account: e.target.value })} /></label>
          <label className="f"><span>{t.made_at}</span><input type="url" value={it.url} placeholder={prov?.console ?? "https://"} spellCheck={false} onChange={(e) => patch({ url: e.target.value })} /></label>
          <label className="f"><span>{t.issued}</span><input type="date" lang={lang} value={it.issuedAt ?? ""} onChange={(e) => patch({ issuedAt: e.target.value || undefined })} /></label>
          <label className="f"><span>{t.expires}</span><input type="date" lang={lang} value={it.expiresAt ?? ""} onChange={(e) => patch({ expiresAt: e.target.value || undefined })} /></label>
        </div>
        <label className="f"><span>{t.notes}</span><textarea rows={3} value={it.notes} onChange={(e) => patch({ notes: e.target.value })} /></label>
      </details>
    </form>
  );
}
