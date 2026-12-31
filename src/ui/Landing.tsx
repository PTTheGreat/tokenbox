import { useEffect, useMemo, useRef, useState } from "react";
import { importKey, sealJson } from "../core/crypto";
import { randomBytes } from "../core/encoding";
import { LangSwitch, PasskeyButton } from "./Gate";
import { Icon, Logo } from "./icons";
import { ErrorNote, ProviderLogo, useApp } from "./parts";

const REPO = "https://github.com/PTTheGreat/tokenbox";

interface DemoRow {
  provider: string;
  zh: [string, string];
  en: [string, string];
  key: string;
}

const DEMO: DemoRow[] = [
  { provider: "anthropic", zh: ["Claude 主账号", "客服机器人，跑在 Fly.io"], en: ["Claude main", "Support bot on Fly.io"], key: "sk-ant-api03-••••x7Qa" },
  { provider: "openai", zh: ["博客摘要", "每晚生成文章摘要"], en: ["Blog summaries", "Nightly article digests"], key: "sk-proj-••••9fKd" },
  { provider: "deepseek", zh: ["翻译脚本", "字幕批量翻译，本机用"], en: ["Subtitle script", "Batch translation, local"], key: "sk-••••41be" },
  { provider: "github", zh: ["发布机器人", "只有 releases 写权限"], en: ["Release bot", "Write access to releases only"], key: "github_pat_••••mW2s" },
];

/** Encrypt the demo rows for real, with a throwaway key, so what we show is what a server would hold. */
function useSealed(lang: "zh" | "en") {
  const [rows, setRows] = useState<string[]>([]);
  useEffect(() => {
    void (async () => {
      const key = await importKey(randomBytes(32));
      setRows(await Promise.all(DEMO.map(async (r) => (await sealJson(key, { ...r, name: r[lang] }, "demo")).ct)));
    })();
  }, [lang]);
  return rows;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Turns one string into another, character by character. Jumps straight there with reduced motion. */
function Scramble({ text, delay = 0 }: { text: string; delay?: number }) {
  const [shown, setShown] = useState(text);
  const from = useRef(text);
  useEffect(() => {
    const start = from.current;
    if (start === text) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = text;
      setShown(text);
      return;
    }
    let frame = 0;
    const t0 = performance.now() + delay;
    const run = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / 480));
      const length = Math.round(start.length + (text.length - start.length) * p);
      const settled = Math.floor(text.length * p);
      let out = "";
      for (let i = 0; i < length; i++) {
        out += i < settled ? text[i] : p === 0 ? start[i] : ALPHABET[(Math.random() * 64) | 0];
      }
      from.current = out;
      setShown(out);
      if (p < 1) frame = requestAnimationFrame(run);
      else from.current = text;
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [text, delay]);
  return <>{shown}</>;
}

function Demo() {
  const { t, lang } = useApp();
  const [side, setSide] = useState<"you" | "server">("you");
  const touched = useRef(false);
  const sealed = useSealed(lang);

  // Show the point once by itself, then leave it to the visitor.
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timers = [
      setTimeout(() => !touched.current && setSide("server"), 2200),
      setTimeout(() => !touched.current && setSide("you"), 5200),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  const pick = (s: "you" | "server") => {
    touched.current = true;
    setSide(s);
  };
  const server = side === "server" && sealed.length > 0;
  return (
    <div className={`demo ${server ? "is-server" : ""}`}>
      <div className="seg" role="group">
        <button type="button" aria-pressed={side === "you"} onClick={() => pick("you")}>{t.demo_you}</button>
        <button type="button" aria-pressed={side === "server"} onClick={() => pick("server")}>{t.demo_server}</button>
      </div>
      <ul aria-label={server ? t.demo_server : t.demo_you}>
        {DEMO.map((r, i) => {
          const ct = sealed[i] ?? "";
          return (
            <li key={r.provider}>
              <span className="demo-logo">
                <ProviderLogo id={r.provider} size={40} />
                <span className="demo-lock"><Icon.Lock width={18} height={18} /></span>
              </span>
              <span className="demo-text">
                <b><Scramble text={server ? ct.slice(0, 26) : r[lang][0]} delay={i * 70} /></b>
                <span><Scramble text={server ? ct.slice(26, 64) : r[lang][1]} delay={i * 70 + 40} /></span>
              </span>
              <code><Scramble text={server ? ct.slice(64, 84) : r.key} delay={i * 70 + 80} /></code>
            </li>
          );
        })}
      </ul>
      <p className="demo-note">{server ? t.demo_note_server : t.demo_note_you}</p>
    </div>
  );
}

const STRIP = ["openai", "anthropic", "google", "deepseek", "moonshot", "dashscope", "zhipu", "elevenlabs", "siliconflow", "openrouter", "xai", "groq", "supabase", "perplexity", "huggingface", "github"];

export function Landing({ onCreate, onOpen, onRecover }: { onCreate: () => Promise<void>; onOpen: () => Promise<void>; onRecover: () => void }) {
  const { t } = useApp();
  const [error, setError] = useState("");
  const recover = useMemo(() => <button type="button" className="quiet" onClick={onRecover}>{t.have_code}</button>, [onRecover, t]);
  return (
    <div className="landing">
      <header className="l-top">
        <span className="wordmark"><Logo />TokenBox</span>
        <nav>
          <LangSwitch />
          <PasskeyButton label={t.open_mine} onGo={onOpen} className="" onError={setError} icon={false} />
        </nav>
      </header>

      <main>
        <section className="l-hero">
          <div className="l-copy">
            <h1><span>{t.hero_1}</span><span>{t.hero_2}</span></h1>
            <p>{t.hero_sub}</p>
            <div className="l-cta">
              <PasskeyButton label={t.create} onGo={onCreate} onError={setError} />
              <div className="l-cta-sub"><span className="muted">{t.no_account}</span>{recover}</div>
            </div>
            <ErrorNote>{error}</ErrorNote>
          </div>
          <Demo />
        </section>

        <section className="l-how">
          <article className="how-paste">
            <h2>{t.how_1_t}</h2>
            <p>{t.how_1_b}</p>
            <div className="sniff" aria-hidden>
              <code>sk-ant-api03-Rk9vTm2x••••••</code>
              <span className="chip"><ProviderLogo id="anthropic" size={24} />{t.looks_like} Anthropic</span>
            </div>
            <div className="strip" aria-hidden>{STRIP.map((id) => <ProviderLogo key={id} id={id} size={44} />)}</div>
          </article>
          <article className="how-touch">
            <h2>{t.how_2_t}</h2>
            <p>{t.how_2_b}</p>
            <div className="touch" aria-hidden><Icon.Passkey width={56} height={56} strokeWidth={1.4} /></div>
          </article>
          <article className="how-sync">
            <h2>{t.how_3_t}</h2>
            <p>{t.how_3_b}</p>
            <div className="devices" aria-hidden>
              <span className="dev-laptop"><i><ProviderLogo id="openai" size={26} /><em>sk-proj-••••9fKd</em></i></span>
              <span className="dev-line" />
              <span className="dev-phone"><i><ProviderLogo id="openai" size={26} /></i></span>
            </div>
          </article>
        </section>

        <section className="l-faq">
          <h2>{t.faq_title}</h2>
          <div>
            {t.faq.map(([q, a], i) => (
              <details key={q} open={i === 0} name="faq">
                <summary>{q}<Icon.Plus /></summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="l-foot">
        <span className="wordmark small"><Logo size={20} />TokenBox</span>
        <nav>
          <a href={`${REPO}/blob/main/SECURITY.md`} target="_blank" rel="noreferrer">{t.security_doc}</a>
          <a href={REPO} target="_blank" rel="noreferrer">{t.source}</a>
        </nav>
      </footer>
    </div>
  );
}
