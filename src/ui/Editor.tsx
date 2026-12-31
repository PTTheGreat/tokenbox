import { useMemo, useState } from "react";
import { blankItem, type Environment, type Item } from "../core/items";
import { PROVIDERS, detectKey, getProvider, parseDotenv } from "../core/providers";
import { Icon } from "./icons";
import { Button, IconButton, ProviderLogo, useApp } from "./parts";

const autoTitle = (title: string) => !title || PROVIDERS.some((p) => title === p.name);

export function Editor({ initial, isNew, others, onDirty, onEnv, onSave, onCancel }: {
  initial: Item;
  isNew: boolean;
  others: Item[];
  onDirty: () => void;
  onEnv: (lines: { name: string; value: string }[]) => void;
  onSave: (it: Item) => Promise<void>;
  onCancel: () => void;
}) {
  const { t, lang, platform } = useApp();
  const [it, setIt] = useState<Item>(() => structuredClone(initial));
  const [picked, setPicked] = useState(!isNew);
  const [show, setShow] = useState(false);
  const [tags, setTags] = useState(initial.tags.join(", "));
  const [saving, setSaving] = useState(false);
  const patch = (p: Partial<Item>) => {
    onDirty();
    setIt((old) => ({ ...old, ...p }));
  };

  const found = useMemo(() => detectKey(it.secret), [it.secret]);
  const twin = it.secret ? others.find((o) => o.id !== it.id && o.secret === it.secret) : undefined;
  const projects = useMemo(() => [...new Set(others.map((o) => o.project).filter(Boolean))], [others]);
  const prov = getProvider(it.provider);
  const provName = prov.id === "custom" ? t.other_provider : prov.name;

  const setSecret = (raw: string) => {
    const secret = raw.trim();
    const [guess] = detectKey(secret).providers;
    if (picked || !guess) return patch({ secret });
    patch({ secret, provider: guess, title: autoTitle(it.title) ? getProvider(guess).name : it.title });
  };
  /** True when it was a whole .env file and has been handed over to the import dialog. */
  const takeEnv = (text: string) => {
    const lines = parseDotenv(text).filter((l) => l.value.length >= 8);
    if (!isNew || lines.length < 2) return false;
    onEnv(lines);
    return true;
  };
  const pick = (id: string) => {
    setPicked(true);
    patch({ provider: id, title: autoTitle(it.title) ? (id === "custom" ? "" : getProvider(id).name) : it.title });
  };
  const setField = (i: number, p: Partial<Item["fields"][number]>) => patch({ fields: it.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!it.secret || saving) return;
    setSaving(true);
    await onSave({
      ...it,
      title: it.title.trim() || provName,
      purpose: it.purpose.trim(),
      project: it.project.trim(),
      tags: tags.split(/[,，、]/).map((s) => s.trim()).filter(Boolean),
      fields: it.fields.filter((f) => f.label.trim() || f.value.trim()),
    }).finally(() => setSaving(false));
  };
  const hasMore = !isNew && !!(it.account || it.baseUrl || it.expiresAt || it.tags.length || it.notes || it.fields.length);

  return (
    <form className="detail editor" onSubmit={submit} autoComplete="off">
      <header className="d-bar">
        <IconButton label={t.back} className="only-narrow" onClick={onCancel}><Icon.Back /></IconButton>
        <h2 className="grow">{isNew ? t.new_key : t.edit_key}</h2>
        <Button className="small wide-only" onClick={onCancel}>{t.cancel}</Button>
        <Button type="submit" className="primary small" busy={saving} disabled={!it.secret}>{t.save}</Button>
      </header>

      <div className={`paste ${it.secret ? "has" : ""}`}>
        <ProviderLogo id={it.provider} size={44} />
        <input
          type={show || !it.secret ? "text" : "password"}
          value={it.secret}
          placeholder={t.key_ph}
          aria-label={t.key}
          autoFocus={isNew && !it.secret}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          onChange={(e) => setSecret(e.target.value)}
          onPaste={(e) => takeEnv(e.clipboardData.getData("text/plain")) && e.preventDefault()}
        />
        {!it.secret && platform.kind === "web" && (
          <Button className="small" onClick={() => void navigator.clipboard.readText().then((text) => takeEnv(text) || setSecret(text), () => {})}>{t.paste}</Button>
        )}
        {it.secret && <IconButton label={show ? t.hide : t.show} onClick={() => setShow(!show)}>{show ? <Icon.EyeOff /> : <Icon.Eye />}</IconButton>}
      </div>
      {it.secret && isNew && (
        <div className="found">
          {found.providers.length ? (
            <>
              <span className="muted">{found.providers.length > 1 ? t.could_be : t.looks_like}</span>
              {found.providers.map((id) => (
                <button type="button" key={id} className="chip" aria-pressed={it.provider === id} onClick={() => pick(id)}><ProviderLogo id={id} size={22} />{getProvider(id).name}</button>
              ))}
            </>
          ) : (
            <span className="muted">{t.unknown_format}</span>
          )}
        </div>
      )}
      {!isNew && <p className="hint">{t.replace_note}</p>}
      {twin && <p className="hint warn">{t.already_have(twin.title)}</p>}

      <label className="f">
        <span>{t.purpose}</span>
        <textarea className="big" rows={2} value={it.purpose} placeholder={t.purpose_ph} autoFocus={isNew && !!it.secret} onChange={(e) => patch({ purpose: e.target.value })} />
      </label>
      <div className="f2">
        <label className="f"><span>{t.name}</span><input value={it.title} placeholder={provName} onChange={(e) => patch({ title: e.target.value })} /></label>
        <label className="f">
          <span>{t.provider}</span>
          <select value={it.provider} onChange={(e) => pick(e.target.value)}>{PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.id === "custom" ? t.other_provider : p.name}</option>)}</select>
        </label>
        <label className="f">
          <span>{t.project}</span>
          <input list="projects" value={it.project} onChange={(e) => patch({ project: e.target.value })} />
          <datalist id="projects">{projects.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        <fieldset className="f">
          <legend>{t.environment}</legend>
          <div className="seg">
            {(["dev", "staging", "prod"] as Environment[]).map((k) => (
              <button type="button" key={k} aria-pressed={it.environment === k} onClick={() => patch({ environment: it.environment === k ? "" : k })}>{t.env[k]}</button>
            ))}
          </div>
        </fieldset>
      </div>

      <details className="more" open={hasMore || undefined}>
        <summary>{t.more_info}<Icon.Down /></summary>
        <div className="f2">
          <label className="f"><span>{t.account}</span><input value={it.account} placeholder={t.account_ph} onChange={(e) => patch({ account: e.target.value })} /></label>
          <label className="f"><span>{t.base_url}</span><input className="mono" value={it.baseUrl} placeholder={prov.baseUrl ?? "https://"} spellCheck={false} onChange={(e) => patch({ baseUrl: e.target.value })} /></label>
          <label className="f"><span>{t.issued}</span><input type="date" lang={lang} value={it.issuedAt ?? ""} onChange={(e) => patch({ issuedAt: e.target.value || undefined })} /></label>
          <label className="f"><span>{t.expires}</span><input type="date" lang={lang} value={it.expiresAt ?? ""} onChange={(e) => patch({ expiresAt: e.target.value || undefined })} /></label>
        </div>
        <label className="f"><span>{t.tags}</span><input value={tags} placeholder={t.tags_ph} onChange={(e) => { onDirty(); setTags(e.target.value); }} /></label>
        <label className="f"><span>{t.notes}</span><textarea rows={3} value={it.notes} onChange={(e) => patch({ notes: e.target.value })} /></label>
        <div className="f">
          {it.fields.length > 0 && <span>{t.extra}</span>}
          {it.fields.map((f, i) => (
            <div className="fx" key={f.id}>
              <input placeholder={t.field_name} aria-label={t.field_name} value={f.label} onChange={(e) => setField(i, { label: e.target.value })} />
              <input className="mono" placeholder={t.field_value} aria-label={t.field_value} type={f.secret ? "password" : "text"} autoComplete="off" value={f.value} onChange={(e) => setField(i, { value: e.target.value })} />
              <IconButton label={t.secret} aria-pressed={f.secret} onClick={() => setField(i, { secret: !f.secret })}>{f.secret ? <Icon.EyeOff /> : <Icon.Eye />}</IconButton>
              <IconButton label={t.delete} onClick={() => patch({ fields: it.fields.filter((_, j) => j !== i) })}><Icon.Close /></IconButton>
            </div>
          ))}
          <Button className="small" onClick={() => patch({ fields: [...it.fields, { id: blankItem().id, label: "", value: "", secret: true }] })}><Icon.Plus />{t.add_field}</Button>
        </div>
      </details>
    </form>
  );
}
