import { useState } from "react";
import type { Line } from "../core/capture";
import { blankItem, type Item } from "../core/items";
import { detectKey, getProvider, providerFromEnvName } from "../core/providers";
import { Button, Dialog, PlatformLogo, TagPicker, knownTags, maskKey, useApp } from "./parts";

const LOOKS_SECRET = /KEY|TOKEN|SECRET|PASS|CREDENTIAL|AUTH/i;

export function EnvImport({ lines, items, room, onClose, onSave }: { lines: Line[]; items: Item[]; room: number; onClose: () => void; onSave: (items: Item[]) => Promise<void> }) {
  const { t } = useApp();
  const have = new Set(items.map((i) => i.secret));
  const rows = lines.map((l) => ({ ...l, provider: detectKey(l.value).providers[0] ?? providerFromEnvName(l.name) ?? "" }));
  const [on, setOn] = useState(() => rows.map((r) => !have.has(r.value) && (LOOKS_SECRET.test(r.name) || detectKey(r.value).providers.length > 0)));
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const n = on.filter(Boolean).length;
  return (
    <Dialog title={t.import_env} onClose={onClose}>
      <ul className="picks">
        {rows.map((r, i) => (
          <li key={i}>
            <label>
              <input type="checkbox" checked={on[i]} onChange={() => setOn(on.map((v, j) => (j === i ? !v : v)))} />
              <PlatformLogo of={{ provider: r.provider, service: r.name }} size={30} />
              <span><b>{r.name}</b><code>{maskKey(r.value)}</code></span>
            </label>
          </li>
        ))}
      </ul>
      <label className="f"><span>{t.what_for_many}</span><input value={title} placeholder={t.what_for_ph} onChange={(e) => setTitle(e.target.value)} /></label>
      <TagPicker value={tags} known={knownTags(items, t)} onChange={setTags} />
      {n > room && <p className="hint warn">{t.up_too_many(room)}</p>}
      <footer>
        <Button onClick={onClose}>{t.cancel}</Button>
        <Button
          className="primary"
          busy={busy}
          disabled={!n || n > room}
          onClick={() => {
            setBusy(true);
            void onSave(
              rows
                .filter((_, i) => on[i])
                .map((r) => blankItem({ provider: r.provider, title: title.trim() || r.name, secret: r.value, tags, env: getProvider(r.provider)?.env === r.name ? "" : r.name })),
            );
          }}
        >
          {t.save_n(n)}
        </Button>
      </footer>
    </Dialog>
  );
}
