import { useEffect, useRef, useState } from "react";
import { importKey, sealJson } from "../core/crypto";
import { randomBytes } from "../core/encoding";
import { KINDS, PROVIDERS } from "../core/providers";
import { OPERATOR, OPERATOR_SITE } from "./brand";
import { LangSwitch, PasskeyButton } from "./Gate";
import { Icon } from "./icons";
import { Commands, DocLink, ErrorNote, PlatformLogo, useApp } from "./parts";
import { Squirrel, Wordmark } from "./Squirrel";

const REPO = "https://github.com/PTTheGreat/tokenbox";
/** Where vite.config.ts puts the extension. */
const TRIAL = "/download/keysquirrel-extension.zip";
/** There is no window while the page is being built. */
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const logo = (provider: string, size: number, service = "") => <PlatformLogo of={{ provider, service }} size={size} />;

// ---------- copying a key, start to finish ----------

/** What has happened so far, in order. */
const STEPS = ["rest", "reach", "copied", "asked", "typed", "tagged", "press", "stored"] as const;
type Step = (typeof STEPS)[number];
const AT: Record<Step, number> = { rest: 0, reach: 900, copied: 1700, asked: 2050, typed: 3000, tagged: 4300, press: 4900, stored: 5600 };

function Scene() {
  const { t } = useApp();
  const [step, setStep] = useState<Step>(() => (calm() ? "tagged" : "rest"));
  const [typed, setTyped] = useState(() => (calm() ? t.scene_title.length : 0));
  const [run, setRun] = useState(0);
  const after = (s: Step) => STEPS.indexOf(step) >= STEPS.indexOf(s);

  useEffect(() => {
    if (calm() && run === 0) return;
    setTyped(0);
    const timers = STEPS.map((s) => setTimeout(() => setStep(s), AT[s]));
    for (let i = 1; i <= t.scene_title.length; i++) timers.push(setTimeout(() => setTyped(i), AT.typed + (i * 1000) / t.scene_title.length));
    return () => timers.forEach(clearTimeout);
  }, [run, t]);

  return (
    <figure className={`scene at-${step}`}>
      <div className="scene-page" aria-hidden>
        <div className="scene-bar"><i /><i /><i /><span>openrouter.ai/settings/keys</span></div>
        <div className="scene-dialog">
          <b>{t.scene_page}</b>
          <p>{t.scene_once}</p>
          <div className="scene-key"><code>sk-or-v1-9f3a17c04be2…c41e</code><span className="scene-copy">{after("copied") ? <Icon.Check width={16} height={16} /> : <Icon.Copy width={16} height={16} />}{after("copied") ? t.copied : t.copy}</span></div>
        </div>
      </div>
      <div className="scene-card" aria-hidden>
        <Squirrel className="peek" pose="sit" width={128} />
        {after("stored") ? (
          <div className="stored"><Squirrel width={104} /><b>{t.stored}</b></div>
        ) : (
          <div className="save">
            <div className="s-key">{logo("openrouter", 40)}<div><b>OpenRouter</b><code>sk-or-v1-••••c41e</code></div></div>
            <div className="f"><span>{t.what_for}</span><p className={typed ? "field" : "field empty"}>{typed ? t.scene_title.slice(0, typed) : t.what_for_ph}</p></div>
            <div className="picker"><span className="tag" aria-pressed={after("tagged")}>{t.tag_defaults[0]}</span><span className="tag" aria-pressed="false">{t.tag_defaults[1]}</span><span className="tag add"><Icon.Plus width={15} height={15} /></span></div>
            <span className="btn primary"><Icon.Passkey width={19} height={19} />{t.save}</span>
          </div>
        )}
      </div>
      <svg className="scene-hand" width="26" height="28" viewBox="0 0 26 28" aria-hidden><path d="M4 2.5 22 13.5l-8.2 1.6-4.3 7.4Z" fill="#fff" stroke="#13201b" strokeWidth="1.8" strokeLinejoin="round" /></svg>
      <figcaption>
        {t.scene_note} <button type="button" onClick={() => setRun(run + 1)}>{t.again}</button>
      </figcaption>
    </figure>
  );
}

// ---------- what you see, what the server sees ----------

interface DemoRow {
  provider: string;
  zh: [string, string];
  en: [string, string];
  key: string;
}

const DEMO: DemoRow[] = [
  { provider: "openrouter", zh: ["博客的自动摘要", "OpenRouter · 工作"], en: ["Blog summaries", "OpenRouter · Work"], key: "sk-or-v1-••••c41e" },
  { provider: "firecrawl", zh: ["每天抓一次竞品价格", "Firecrawl · 工作"], en: ["Daily price checks", "Firecrawl · Work"], key: "fc-••••41be" },
  { provider: "anthropic", zh: ["客服机器人", "Anthropic · 工作"], en: ["Support bot", "Anthropic · Work"], key: "sk-ant-api03-••••x7Qa" },
  { provider: "github", zh: ["家里那台 NAS 的备份", "GitHub · 个人"], en: ["Home NAS backups", "GitHub · Personal"], key: "github_pat_••••mW2s" },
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
    if (calm()) {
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
      for (let i = 0; i < length; i++) out += i < settled ? text[i] : p === 0 ? start[i] : ALPHABET[(Math.random() * 64) | 0];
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

function TwoSides() {
  const { t, lang } = useApp();
  const [side, setSide] = useState<"you" | "server">("you");
  const sealed = useSealed(lang);
  const server = side === "server" && sealed.length > 0;
  return (
    <div className={`demo ${server ? "is-server" : ""}`}>
      <div className="seg" role="group">
        <button type="button" aria-pressed={side === "you"} onClick={() => setSide("you")}>{t.demo_you}</button>
        <button type="button" aria-pressed={side === "server"} onClick={() => setSide("server")}>{t.demo_server}</button>
      </div>
      <ul aria-label={server ? t.demo_server : t.demo_you}>
        {DEMO.map((r, i) => {
          const ct = sealed[i] ?? "";
          return (
            <li key={r.provider}>
              <span className="demo-logo">{logo(r.provider, 40)}<span className="demo-lock"><Icon.Lock width={18} height={18} /></span></span>
              <span className="demo-text">
                <b><Scramble text={server ? ct.slice(0, 26) : r[lang][0]} delay={i * 70} /></b>
                <span><Scramble text={server ? ct.slice(26, 64) : r[lang][1]} delay={i * 70 + 40} /></span>
              </span>
              <code><Scramble text={server ? ct.slice(64, 80) : r.key.slice(-8)} delay={i * 70 + 80} /></code>
            </li>
          );
        })}
      </ul>
      <p className="demo-note">{server ? t.demo_note_server : t.demo_note_you}</p>
    </div>
  );
}

// ---------- the page ----------

/** `has`: this device already has a vault, so the way in comes first. */
export function Landing({ has, onCreate, onOpen, onRecover }: { has: boolean; onCreate: () => Promise<void>; onOpen: () => Promise<void>; onRecover: () => void }) {
  const { t, lang } = useApp();
  const [error, setError] = useState("");
  const [blog, price] = DEMO;
  // The section a link points to wasn't there yet when the page loaded.
  useEffect(() => {
    if (location.hash && !scrollY) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  const open = (className: string, icon: boolean) => <PasskeyButton label={t.open_mine} intent="open" onGo={onOpen} className={className} onError={setError} icon={icon} />;
  const create = (className?: string) => <PasskeyButton label={t.create} intent="create" onGo={onCreate} className={className} onError={setError} />;
  return (
    <div className="landing">
      <header className="l-top">
        <Wordmark />
        <nav>
          <a href="#safe">{t.nav_safe}</a>
          <a href="#get">{t.nav_get}</a>
          <LangSwitch />
          {open("", false)}
        </nav>
      </header>

      <main>
        <section className="l-hero forest">
          <div className="l-copy">
            <h1><span>{t.hero_1}</span><span>{t.hero_2}</span></h1>
            <p>{t.hero_sub}</p>
            <div className="l-go">
              {has ? open("primary big", true) : create()}
              <a className="btn outline big" href="#get">{t.get_go}</a>
            </div>
            <p className="l-safe"><Icon.Lock width={17} height={17} /><span>{t.safe} <a href="#safe">{t.safe_how}</a></span></p>
            {!has && <div className="l-small"><span>{t.no_account}</span><button type="button" className="quiet" onClick={onRecover}>{t.have_code}</button></div>}
            <ErrorNote>{error}</ErrorNote>
          </div>
          <Scene />
        </section>

        <section className="l-pair">
          <article>
            <h2>{t.find_t}</h2>
            <p>{t.find_b}</p>
            <div className="l-stage" aria-hidden>
              <div className="mini">
                <p className="mini-search"><Icon.Search width={16} height={16} />{t.find_q}<i /></p>
                <div className="fill-row on">{logo(blog.provider, 32)}<span className="row-text"><b>{blog[lang][0]}</b><span>{blog[lang][1]}</span></span><kbd>↵ {t.copy}</kbd></div>
                <div className="fill-row">{logo("deepseek", 32)}<span className="row-text"><b>{lang === "zh" ? "周报摘要脚本" : "Old blog importer"}</b><span>{lang === "zh" ? "DeepSeek · 个人" : "DeepSeek · Personal"}</span></span><code>••••7d1f</code></div>
              </div>
            </div>
          </article>
          <article>
            <h2>{t.use_t}</h2>
            <p>{t.use_b}</p>
            <div className="l-stage" aria-hidden>
              <div className="mini-form">
                <span>Key</span><span>Value</span>
                <code>FIRECRAWL_API_KEY</code><code className="on"><i /></code>
              </div>
              <div className="mini drop">
                <div className="fill-row on">{logo(price.provider, 32)}<span className="row-text"><b>{price[lang][0]}</b><span>Firecrawl</span></span><code>••••41be</code></div>
                <div className="fill-row">{logo(blog.provider, 32)}<span className="row-text"><b>{blog[lang][0]}</b><span>OpenRouter</span></span><code>••••c41e</code></div>
              </div>
            </div>
          </article>
        </section>

        <section className="l-trust" id="safe">
          <div><h2>{t.trust_t}</h2><p>{t.trust_b}</p></div>
          <TwoSides />
          <dl>
            {t.trust.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}
          </dl>
          <DocLink to="security">{t.trust_more}</DocLink>
        </section>

        <section className="l-get" id="get">
          <h2>{t.get_t}</h2>
          <p>{t.get_b}</p>
          <article className="l-ext forest">
            <div>
              <h3>{t.get_ext}</h3>
              <p>{t.get_ext_b}</p>
              <a className="btn primary big" href={TRIAL} download><Icon.Download width={20} height={20} />{t.get_ext_go}</a>
              <small>{t.get_ext_needs}</small>
            </div>
            <div>
              <b>{t.get_ext_state}</b>
              <ol>{t.get_ext_how.map((step) => <li key={step}>{step}</li>)}</ol>
            </div>
          </article>
          <article className="l-term">
            <div>
              <h3>{t.get_term}</h3>
              <p>{t.get_term_b}</p>
              <small>{t.get_term_needs}</small>
            </div>
            <div>
              <b>{t.ag_how}</b>
              <Commands />
            </div>
          </article>
          <article>
            <h3>{t.get_web}</h3>
            <p>{t.get_web_b}</p>
            {has ? open("", true) : create("")}
          </article>
          <article>
            <h3>{t.get_ios}<span>{t.get_ios_state}</span></h3>
            <p>{t.get_ios_b}</p>
          </article>
        </section>

        <section className="l-wall">
          <div><h2>{t.wall_t}</h2><p>{t.wall_b(PROVIDERS.length)}</p></div>
          <dl>
            {KINDS.map((k) => (
              <div key={k}>
                <dt>{t.kind[k]}</dt>
                <dd>{PROVIDERS.filter((p) => p.kind === k).map((p) => <span key={p.id} title={p.name}>{logo(p.id, 44)}</span>)}</dd>
              </div>
            ))}
            <div><dt>{t.wall_more}</dt><dd><span className="yours"><Icon.Plus /></span></dd></div>
          </dl>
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

      <footer className="l-foot forest">
        <Squirrel pose="asleep" width={150} />
        <p>{t.foot}</p>
        <nav>
          <DocLink to="privacy" />
          <DocLink to="security" />
          <DocLink to="support" />
          <a href={REPO} target="_blank" rel="noreferrer">{t.source}</a>
          <a href={OPERATOR_SITE} target="_blank" rel="noreferrer">{t.made_by(OPERATOR)}</a>
        </nav>
      </footer>
    </div>
  );
}
