/**
 * Pictures for the Chrome Web Store, in both languages: npm run preview, then node scripts/store.mjs [out]
 * Every screen is the real extension with made-up keys, on plain stand-in pages.
 */
import { mkdirSync, mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { SITE_MATCHES } from "../src/core/providers.ts";
import { COLORS, SITTING, WORDMARK } from "../src/ui/brand.ts";
import { dict } from "../src/ui/i18n.ts";
import { servePages } from "../tests/pages.mjs";

const OUT = resolve(process.argv[2] ?? "docs/store");
const BASE = "http://localhost:5173";
const EXT = mkdtempSync(join(tmpdir(), "keysquirrel-store-"));
cpSync(resolve(import.meta.dirname, "../dist-extension"), EXT, { recursive: true });
const manifest = JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8"));
manifest.host_permissions.push(...SITE_MATCHES);
writeFileSync(join(EXT, "manifest.json"), JSON.stringify(manifest));
const AUTHENTICATOR = { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true };

const chars = (set, n) => [...randomBytes(n)].map((b) => set[b % set.length]).join("");
const hex = (n) => chars("0123456789abcdef", n);
const mix = (n) => chars("ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789", n);

const TEXT = {
  zh: {
    locale: "zh-CN", work: "工作", personal: "个人", first: "博客的自动摘要", find: "工作",
    keys: [["读书笔记搜索", 1, () => `sk-proj-${mix(48)}`], ["家里 NAS 的备份", 1, () => `github_pat_${mix(60)}`], ["网站部署", 0, () => `vcp_${mix(40)}`], ["客服机器人", 0, () => `sk-ant-api03-${mix(60)}`], ["每天抓一次竞品价格", 0, () => `fc-${hex(32)}`]],
    shots: [
      ["复制了新 key，它自己弹出来", "平台和名字已经填好。选个标签，点保存就行"],
      ["要填的地方，点一下就填好", "选一把，变量名和值一起填上"],
      ["搜两个字，马上找到", "按用途、平台、标签或者后四位搜，回车就复制"],
      ["工作的、个人的，每台设备都有", "加密同步，断网也能打开"],
      ["我们打不开你的保险箱", "在你的设备上加密后才上传，用 passkey 打开，没有主密码"],
    ],
  },
  en: {
    locale: "en-US", work: "Work", personal: "Personal", first: "Blog summaries", find: "wo",
    keys: [["Book notes search", 1, () => `sk-proj-${mix(48)}`], ["Home NAS backups", 1, () => `github_pat_${mix(60)}`], ["Site deploys", 0, () => `vcp_${mix(40)}`], ["Support bot", 0, () => `sk-ant-api03-${mix(60)}`], ["Daily price checks", 0, () => `fc-${hex(32)}`]],
    shots: [
      ["Copy a new key and it pops up", "Platform and name are filled in. Pick a tag and save"],
      ["Click a field and it's filled in", "Pick a key. The variable name goes in with it"],
      ["Two letters and you've found it", "Search by purpose, platform, tag or last four. Enter copies"],
      ["Work and personal, on every device", "Synced with encryption, and it opens offline"],
      ["We can't open your vault", "Encrypted on your device, opened with a passkey. No master password"],
    ],
  },
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const png = (b) => `data:image/png;base64,${b.toString("base64")}`;

/** The real thing, photographed at twice the size. */
async function screens(lang) {
  const x = TEXT[lang];
  const t = dict[lang];
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "keysquirrel-shots-")), {
    channel: "chrome", headless: true, locale: x.locale, viewport: null, colorScheme: null,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", `--lang=${x.locale}`, "--window-size=1260,810", "--force-device-scale-factor=2", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"],
  });
  ctx.setDefaultTimeout(8000);
  await servePages(ctx);
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  const url = (q = "") => `chrome-extension://${new URL(sw.url()).host}/popup.html${q}`;
  await wait(800);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: AUTHENTICATOR });
  await page.goto(url("?auth=create"));
  const code = await page.getByTestId("recovery-code").getAttribute("aria-label");
  await page.getByText(t.code_ack).click();
  await page.getByRole("button", { name: t.code_done }).click();
  await page.goto(url("?full=1"));
  await page.getByRole("button", { name: t.intro_yes }).click();
  for (const [title, personal, key] of x.keys) {
    await page.getByRole("button", { name: t.add, exact: true }).first().click();
    await page.getByLabel(t.key, { exact: true }).fill(key());
    await page.getByLabel(t.what_for).fill(title);
    await page.getByRole("button", { name: personal ? x.personal : x.work, exact: true }).last().click();
    await page.getByRole("button", { name: t.save, exact: true }).click();
    await page.locator(".rows li").filter({ hasText: title }).waitFor();
  }
  const plain = (p) => p.evaluate(() => { const top = document.querySelector(".top"); top.lastChild.remove(); top.lastChild.data = "Console"; document.documentElement.style.setProperty("--c", "#4b5563"); });
  const card = async () => { for (let i = 0; i < 60; i++) { const f = page.frames().find((f) => f.url().includes("card.html")); if (f && (await f.locator(".card-in > *").count().catch(() => 0))) return f; await wait(100); } throw new Error("no card"); };
  const out = {};

  await page.goto("https://openrouter.ai/settings/keys");
  await plain(page);
  await page.locator("#new").click();
  await page.locator("#name").fill(x.first);
  await page.locator("#create").click();
  await page.locator("#copy").click();
  let c = await card();
  await c.getByRole("button", { name: x.work, exact: true }).click();
  await c.getByLabel(t.what_for).focus();
  await page.keyboard.press("End");
  await wait(700);
  out.save = await page.screenshot();
  await c.getByRole("button", { name: t.save, exact: true }).click();
  await wait(1800);

  await page.goto("https://vercel.com/acme/blog/settings/environment-variables");
  await plain(page);
  await page.getByLabel("environment variable key").click();
  c = await card();
  await c.locator(".fill.ready").waitFor();
  await c.locator(".fill-row").filter({ hasText: x.keys[4][0] }).hover();
  await wait(500);
  out.fill = await page.screenshot();

  await page.goto(url("?full=1"));
  await page.locator(".rows li").filter({ hasText: x.keys[4][0] }).locator(".row-main").click();
  await wait(500);
  out.vault = await page.screenshot();

  const shot = async (width, height, address, before) => {
    const b = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
    const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 2, locale: x.locale });
    await p.goto(address);
    const r = await before(p);
    await b.close();
    return r;
  };
  out.phone = await shot(390, 790, BASE, async (p) => {
    await p.getByRole("button", { name: t.have_code }).click();
    await p.getByLabel(t.recovery).fill(code);
    await p.getByRole("button", { name: t.recover_go, exact: true }).click();
    await p.getByRole("button", { name: t.add_here_skip }).click();
    await p.locator(".rows li").nth(5).waitFor();
    await wait(1500);
    return p.screenshot();
  });
  [out.you, out.server] = await shot(1280, 1000, BASE, async (p) => {
    const list = p.locator(".demo ul");
    await list.scrollIntoViewIfNeeded();
    await p.waitForLoadState("networkidle");
    await wait(300);
    const you = await list.screenshot();
    await p.getByRole("button", { name: t.demo_server }).click();
    await wait(1400);
    return [you, await list.screenshot()];
  });

  const popup = await ctx.newPage();
  await popup.goto(url());
  await popup.setViewportSize({ width: 392, height: 580 });
  await popup.locator(".rows li").first().waitFor();
  await wait(300);
  await popup.keyboard.type(x.find);
  await wait(500);
  out.find = await popup.screenshot();
  await ctx.close();
  return out;
}

const shape = ({ box, shapes }, width, under = COLORS.forest) => {
  const [, , w, h] = box.split(" ").map(Number);
  return `<svg width="${width}" height="${(width * h) / w}" viewBox="${box}">${shapes.map((s) => `<path d="${s.d}" fill="${s.fill ?? "none"}" stroke="${s.stroke === "under" ? under : (s.stroke ?? "none")}" stroke-width="${s.width ?? 0}" stroke-linecap="round" ${s.transform ? `transform="${s.transform}"` : ""}/>`).join("")}</svg>`;
};
const wordmark = (height, fill) => `<svg height="${height}" viewBox="0 0 ${WORDMARK.width} ${WORDMARK.height}"><path d="${WORDMARK.d}" fill="${fill}"/></svg>`;

const geist = readFileSync(resolve(import.meta.dirname, "../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")).toString("base64");
const CSS = `@font-face{font-family:"Geist Variable";font-weight:100 900;src:url(data:font/woff2;base64,${geist})}*{box-sizing:border-box;margin:0}body{width:1280px;height:800px;overflow:hidden;font-family:"Geist Variable","PingFang SC","Noto Sans SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
  .s{position:relative;width:1280px;height:800px;overflow:hidden;background:#e6ebe4;color:#13201b}.s.forest{background:#10332a;color:#fff}
  h1{font-size:54px;font-weight:680;line-height:1.2}p{margin-top:14px;font-size:25px;line-height:1.45;color:#4a5952}.forest p{color:#a9c4b8}
  :lang(en) h1{letter-spacing:-.025em}
  .top{position:absolute;inset:58px 0 auto;text-align:center}img{display:block}
  .win{position:absolute;border-radius:18px;overflow:hidden;background:#fff;box-shadow:0 0 0 1px #13201b1f,0 40px 90px -20px #10332a66}
  .win img{width:100%}.phone{border-radius:44px;border:9px solid #13201b;background:#13201b}.phone img{border-radius:35px}
  .side{position:absolute;left:92px;top:0;height:800px;width:560px;display:flex;flex-direction:column;justify-content:center}
  .two{position:absolute;inset:274px 60px auto;display:grid;grid-template-columns:1fr 1fr;gap:36px}.two h2{margin:0 0 14px 6px;font-size:24px;font-weight:600;color:#a9c4b8}.two div div{padding:6px 14px;border-radius:20px;background:#fff;box-shadow:0 0 0 1px #ffffff26}.two div:last-child div{background:#0a1f19}.two img{width:100%}`;

const browser = await chromium.launch({ channel: "chrome" });
const draw = async (file, html, width, height, lang = "en") => {
  const p = await browser.newPage({ viewport: { width, height } });
  await p.setContent(`<html lang="${lang === "zh" ? "zh-CN" : "en"}"><style>${CSS}</style><body>${html}</body></html>`);
  await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
  await p.screenshot({ path: join(OUT, file) });
  await p.close();
};

await Promise.all(
  Object.keys(TEXT).map(async (lang) => {
    mkdirSync(join(OUT, lang), { recursive: true });
    const s = await screens(lang);
    const words = (n) => `<h1>${TEXT[lang].shots[n][0]}</h1><p>${TEXT[lang].shots[n][1]}</p>`;
    const t = dict[lang];
    const wide = (shot) => `<div class="win" style="left:90px;top:236px;width:1100px"><img src="${png(shot)}"></div>`;
    const all = [
      `<div class="s forest"><div class="top">${words(0)}</div>${wide(s.save)}</div>`,
      `<div class="s"><div class="top">${words(1)}</div>${wide(s.fill)}</div>`,
      `<div class="s"><div class="side">${words(2)}</div><div class="win" style="right:92px;top:62px;width:457px"><img src="${png(s.find)}"></div></div>`,
      `<div class="s"><div class="top">${words(3)}</div><div class="win" style="left:60px;top:236px;width:1000px"><img src="${png(s.vault)}"></div><div class="win phone" style="right:60px;top:300px;width:290px"><img src="${png(s.phone)}"></div></div>`,
      `<div class="s forest"><div class="top">${words(4)}</div><div class="two"><div><h2>${t.demo_you}</h2><div><img src="${png(s.you)}"></div></div><div><h2>${t.demo_server}</h2><div><img src="${png(s.server)}"></div></div></div></div>`,
    ];
    for (const [i, html] of all.entries()) await draw(`${lang}/${i + 1}.png`, html, 1280, 800, lang);
  }),
);

// Not translated, and best without words, so the name is all they say.
await draw("promo-440x280.png", `<div style="width:440px;height:280px;background:#10332a;display:grid;place-content:center;justify-items:center;gap:22px">${shape(SITTING, 158)}${wordmark(36, "#fff")}</div>`, 440, 280);
await draw("promo-1400x560.png", `<div style="width:1400px;height:560px;background:#10332a;display:flex;align-items:center;justify-content:center;gap:92px">${shape(SITTING, 400)}${wordmark(92, "#fff")}</div>`, 1400, 560);
await browser.close();
