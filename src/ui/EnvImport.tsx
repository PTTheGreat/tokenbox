import { useState } from "react";
import { blankItem, type Item } from "../core/items";
import { detectKey, getProvider, providerFromEnvName } from "../core/providers";
import { Button, Dialog, ProviderLogo, maskKey, useApp } from "./parts";

const LOOKS_SECRET = /KEY|TOKEN|SECRET|PASS|CREDENTIAL|AUTH/i;

export function EnvImport({ lines, existing, onClose, onSave }: { lines: { name: string; value: string }[]; existing: Set<string>; onClose: () => void; onSave: (items: Item[]) => Promise<void> }) {
  const { t } = useApp();
  const rows = lines.map((l) => ({ ...l, provider: detectKey(l.value).providers[0] ?? providerFromEnvName(l.name) ?? "custom", have: existing.has(l.value) }));
  const [on, setOn] = useState(() => rows.map((r) => !r.have && (LOOKS_SECRET.test(r.name) || detectKey(r.value).providers.length > 0)));
  const [purpose, setPurpose] = useState("");
  const [busy, setBusy] = useState(false);
  const n = on.filter(Boolean).length;
  return (
    <Dialog title={t.import_env} onClose={onClose}>
      <p className="muted">{t.import_env_body}</p>
      <ul className="env-rows">
        {rows.map((r, i) => (
          <li key={i}>
            <label>
              <input type="checkbox" checked={on[i]} onChange={() => setOn(on.map((v, j) => (j === i ? !v : v)))} />
              <ProviderLogo id={r.provider} size={30} />
              <span><b>{r.name}</b><code>{maskKey(r.value)}</code></span>
            </label>
          </li>
        ))}
      </ul>
      <label className="f"><span>{t.apply_purpose}</span><input value={purpose} placeholder={t.purpose_ph} onChange={(e) => setPurpose(e.target.value)} /></label>
      <footer>
        <Button onClick={onClose}>{t.cancel}</Button>
        <Button
          className="primary"
          busy={busy}
          disabled={!n}
          onClick={() => {
            setBusy(true);
            void onSave(
              rows.filter((_, i) => on[i]).map((r) => blankItem({ provider: r.provider, title: r.provider === "custom" ? r.name : `${getProvider(r.provider).name} · ${r.name}`, secret: r.value, purpose: purpose.trim() })),
            );
          }}
        >
          {t.import_n(n)}
        </Button>
      </footer>
    </Dialog>
  );
}
