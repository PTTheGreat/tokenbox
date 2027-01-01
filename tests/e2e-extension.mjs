/**
 * The built extension in real Chrome, on stand-ins for the sites where keys are made and used
 * (tests/pages.mjs), signed in to the same local server as tests/e2e.mjs:
 *   npm run build:extension && npm run preview, then npm run test:e2e
 * No real site is contacted, and every key is made up.
 */
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { leaveNothing } from "./live.mjs";
import { SITE_MATCHES } from "../src/core/providers.ts";
import { KEYS, servePages } from "./pages.mjs";

const BASE = process.env.BASE ?? "http://localhost:5173";
/** Extra switches for Chrome, for tests/rehearse.mjs. */
const EXTRA = process.env.CHROME_ARGS?.split("|") ?? [];
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const BUILT = resolve(import.meta.dirname, "../dist-extension");
/** Nobody can answer Chrome's own permission question here, so this copy starts out allowed on the platforms' sites. */
const EXT = mkdtempSync(join(tmpdir(), "keysquirrel-build-"));
cpSync(BUILT, EXT, { recursive: true });
{
  const manifest = JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.host_permissions, [`${new URL(BASE).protocol}//${new URL(BASE).hostname}/*`], "as shipped, it can only reach its own site");
  assert.equal(manifest.content_scripts, undefined, "and runs on no page");
  manifest.host_permissions.push(...SITE_MATCHES);
  writeFileSync(join(EXT, "manifest.json"), JSON.stringify(manifest));
}
const AUTHENTICATOR = { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true };

/** One browser with the extension, a tab to browse in, and a passkey device that tab can use. */
async function start(name) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "keysquirrel-ext-")), {
    // The Chrome people install no longer loads extensions from the command line. The one made for testing does.
    channel: process.env.CHROME_CHANNEL ?? "chrome",
    headless: true,
    locale: "zh-CN",
    // A real window and scale: emulated ones don't reach frames that run in another process, like the card.
    viewport: null,
    colorScheme: null,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      "--disable-features=DisableLoadExtensionCommandLineSwitch",
      "--window-size=1200,760",
      `--force-device-scale-factor=${SHOTS ? 2 : 1}`,
      ...(process.env.DARK ? ["--force-dark-mode"] : []),
      // The sites are stand-ins, so nothing but the local server may be reached.
      ...(EXTRA.some((a) => a.includes("proxy")) ? [] : ["--no-proxy-server"]),
      ...(EXTRA.length ? EXTRA : ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"]),
    ],
  });
  ctx.setDefaultTimeout(8000);
  await servePages(ctx);
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  const id = new URL(sw.url()).host;
  const b = { name, ctx, sw, errors: [], sent: [], step: "", url: (q = "") => `chrome-extension://${id}/popup.html${q}` };
  const watch = (p) => {
    p.on("pageerror", (e) => b.errors.push(e.message));
    p.on("console", (m) => m.type() === "error" && !/status of 4/.test(m.text()) && b.errors.push(m.text()));
  };
  ctx.pages().forEach(watch);
  ctx.on("page", watch);
  ctx.on("request", (r) => {
    if (!r.url().startsWith(BASE)) return;
    if (r.postData()) b.sent.push(r.postData());
    b.token = r.headers().authorization ?? b.token;
  });
  b.check = async (what, fn) => {
    b.step = what;
    await fn();
    console.log(`  ok [${name}] ${what}`);
  };
  b.shot = async (p, f) => {
    if (!SHOTS) return;
    await p.waitForTimeout(450);
    await p.screenshot({ path: join(SHOTS, `${f}.png`) });
  };
  b.passkeys = async (page) => {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", { options: AUTHENTICATOR });
  };
  b.popup = async (q) => {
    const p = await ctx.newPage();
    await p.goto(b.url(q));
    return p;
  };
  // Installing it opens its introduction. Passkeys only work in the tab in front, so let that come first.
  if (!ctx.pages().some((p) => p.url() === b.url("?full=1"))) await ctx.waitForEvent("page", (p) => p.url() === b.url("?full=1"));
  b.page = await ctx.newPage();
  await b.passkeys(b.page);
  return b;
}

/** The card on a page, once it has come up. */
async function card(page) {
  for (let i = 0; i < 60; i++) {
    const f = page.frames().find((f) => f.url().includes("card.html"));
    if (f && (await f.locator(".card-in > *").count().catch(() => 0))) return f;
    await page.waitForTimeout(100);
  }
  throw new Error("no card came up");
}
const none = async (page, ms = 700) => {
  await page.waitForTimeout(ms);
  assert.equal(page.frames().filter((f) => f.url().includes("card.html")).length, 0, "no card");
};
const gone = async (page) => {
  for (let i = 0; i < 50; i++) {
    if (!page.frames().some((f) => f.url().includes("card.html"))) return;
    await page.waitForTimeout(100);
  }
  throw new Error("the card stayed");
};
const TITLE = "它用来做什么？";
const makeKey = async (page, name) => {
  await page.getByRole("button", { name: "Create", exact: true }).first().click();
  await page.locator("#name").fill(name);
  await page.locator("#create").click();
  await page.locator("#copy").click();
};
const create = async (b) => {
  await b.page.goto(b.url("?auth=create"));
  const code = await b.page.getByTestId("recovery-code").getAttribute("aria-label");
  await b.page.getByText("我已经把它存在安全的地方").click();
  await b.page.getByRole("button", { name: "进入保险箱" }).click();
  await b.page.waitForTimeout(300);
  return code;
};
const lock = (b) => b.sw.evaluate(() => chrome.storage.session.remove("ks:session"));

// ---------- the way most people will meet it ----------

async function everyday(b) {
  const { page } = b;
  let code = "";
  await b.check("create a vault with a passkey", async () => {
    code = await create(b);
  });

  await b.check("nothing runs on any page until you've read what it reads and said yes", async () => {
    await page.goto("https://openrouter.ai/settings/keys");
    await makeKey(page, "还没同意");
    await none(page);
    assert.deepEqual(await b.sw.evaluate(() => chrome.scripting.getRegisteredContentScripts()), []);
    // It opened this by itself when it was installed.
    const p = b.ctx.pages().find((p) => p.url() === b.url("?full=1"));
    await p.getByText("它会读").waitFor();
    await b.shot(p, "39-intro");
    await p.getByRole("button", { name: "打开自动弹出" }).click();
    await p.locator(".rows, .empty").first().waitFor();
    assert.equal((await b.sw.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length, 2);
    await p.close();
  });

  await b.check("copy a new key: the card comes up over the page's own dialog, with the name already in it", async () => {
    await page.goto("https://openrouter.ai/settings/keys");
    await makeKey(page, "博客摘要");
    const c = await card(page);
    assert.equal(await c.getByLabel(TITLE).inputValue(), "博客摘要");
    await c.getByText("OpenRouter").waitFor();
    await b.shot(page, "40-save");
    // The cursor is in the card, though the page's dialog tries to keep it.
    await page.keyboard.press("End");
    await page.keyboard.type("的脚本");
    assert.equal(await c.getByLabel(TITLE).inputValue(), "博客摘要的脚本");
    await c.getByRole("button", { name: "个人" }).click();
    await page.keyboard.press("Tab");
    await c.getByLabel(TITLE).press("Enter");
    await c.getByText("收好了").waitFor();
    await b.shot(page, "41-stored");
    await gone(page);
    assert.ok(await page.locator("#show").isVisible(), "the page's dialog is still open");
  });

  await b.check("copying it again asks nothing", async () => {
    await page.locator("#done").click();
    await page.evaluate(() => (n = 0));
    await makeKey(page, "x");
    await none(page);
    await page.locator("#done").click();
  });

  await b.check("a new key with an old name can take its place", async () => {
    await makeKey(page, "博客摘要的脚本");
    const c = await card(page);
    await c.getByRole("button", { name: "保存", exact: true }).click();
    await c.getByText("已经有一把").waitFor();
    await b.shot(page, "42-twin");
    await c.getByRole("button", { name: "换掉旧的" }).click();
    await c.getByText("已经换成新的").waitFor();
    await gone(page);
  });

  await b.check("a crawler's key, copied the old-fashioned way; ordinary text is left alone", async () => {
    await page.goto("https://www.firecrawl.dev/app/api-keys");
    await page.locator("h1").click({ clickCount: 3 });
    await page.keyboard.press("ControlOrMeta+c");
    await none(page, 500);
    await page.locator("#copy").click();
    const c = await card(page);
    await c.getByText("Firecrawl").waitFor();
    await c.getByLabel(TITLE).fill("比价爬虫");
    await c.getByRole("button", { name: "工作" }).click();
    await c.getByRole("button", { name: "加标签" }).click();
    await page.keyboard.type("爬虫");
    await page.keyboard.press("Enter");
    await b.shot(page, "43-crawler");
    await c.getByRole("button", { name: "保存", exact: true }).click();
    await gone(page);
  });

  await b.check("the page reloads before you answer: the card comes back with what you typed", async () => {
    await page.goto("https://openrouter.ai/settings/keys");
    await page.evaluate(() => (key[0] = key[0].replace("9f3a", "0b0b")));
    await makeKey(page, "");
    await (await card(page)).getByLabel(TITLE).fill("写到一半");
    await page.waitForTimeout(100);
    await page.reload();
    const c = await card(page);
    assert.equal(await c.getByLabel(TITLE).inputValue(), "写到一半");
    await c.getByRole("button", { name: "关闭" }).click();
    await gone(page);
    assert.equal(await b.sw.evaluate(() => chrome.action.getBadgeText({})), "");
  });

  await b.check("two halves of one credential, copied inside a frame, end up together", async () => {
    await page.goto("https://us-east-1.console.aws.amazon.com/iam/home");
    const inner = page.frameLocator('iframe[src="/frame"]');
    await inner.locator("#id").click();
    let c = await card(page);
    await c.getByLabel(TITLE).fill("图片上传");
    await c.getByRole("button", { name: "保存", exact: true }).click();
    await c.getByText("收好了").waitFor();
    await gone(page);
    await inner.locator("#secret").click();
    c = await card(page);
    await c.getByText("和“图片上传”放在一起？").waitFor();
    await b.shot(page, "44-halves");
    await c.getByRole("button", { name: "放在一起" }).click();
    await gone(page);
  });

  await b.check("Vercel: click the key field and it's there; both the name and the value go in", async () => {
    await page.goto("https://vercel.com/acme/blog/settings/environment-variables");
    await page.getByLabel("environment variable key").click();
    const c = await card(page);
    await c.locator(".fill-row").first().waitFor();
    await b.shot(page, "45-fill");
    await c.locator(".fill.ready").waitFor();
    await c.locator(".fill-row").filter({ hasText: "比价爬虫" }).click();
    await gone(page);
    assert.deepEqual(await page.evaluate(() => state), { key: "FIRECRAWL_API_KEY", value: KEYS.firecrawl });
    await b.shot(page, "46-filled");
    await page.locator("#save").click();
    await page.getByText("Saved FIRECRAWL_API_KEY").waitFor();
  });

  await b.check("a name that's already there decides which key comes first; the keyboard is enough", async () => {
    await page.reload();
    await page.getByLabel("environment variable key").fill("OPENROUTER_API_KEY");
    await page.getByLabel("secret value").click();
    const c = await card(page);
    await c.locator(".fill-row").first().filter({ hasText: "博客摘要的脚本" }).waitFor();
    await c.locator(".fill.ready").waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await gone(page);
    assert.deepEqual(await page.evaluate(() => state), { key: "OPENROUTER_API_KEY", value: KEYS.openrouter2 });
    await page.locator("#note").click();
    await none(page, 400);
  });

  await b.check("locked: one touch in the card opens the vault and fills", async () => {
    await lock(b);
    await page.reload();
    await page.getByLabel("environment variable key").click();
    const c = await card(page);
    await c.getByText("打开后填入").waitFor();
    await b.shot(page, "47-fill-locked");
    await c.locator(".fill-row").click();
    await c.locator(".fill-row").filter({ hasText: "图片上传" }).first().waitFor();
    await b.shot(page, "48-fill-pairs");
    await c.locator(".fill.ready").waitFor();
    await c.locator(".fill-row").filter({ hasText: "AWS_SECRET_ACCESS_KEY" }).click();
    await gone(page);
    assert.deepEqual(await page.evaluate(() => state), { key: "AWS_SECRET_ACCESS_KEY", value: KEYS.awsSecret });
  });

  await b.check("locked: saving asks for one touch, in the same card", async () => {
    await lock(b);
    await page.goto("https://openrouter.ai/settings/keys");
    await page.evaluate(() => (key[0] = key[0].replace("9f3a", "1c1c")));
    await makeKey(page, "锁着的时候存的");
    const c = await card(page);
    await b.shot(page, "49-save-locked");
    await c.getByRole("button", { name: "保存", exact: true }).click();
    await c.getByText("收好了").waitFor();
    await gone(page);
  });

  await b.check("one touch in the sign-in window also renews the sign-in, across three windows", async () => {
    const until = async (what, fn, arg) => {
      for (let i = 0; i < 80; i++) {
        if (await b.sw.evaluate(fn, arg)) return;
        await page.waitForTimeout(100);
      }
      throw new Error(`never happened: ${what}`);
    };
    const relayed = (k) => chrome.storage.session.get(`ks:relay:${k}`).then((s) => !!s[`ks:relay:${k}`]);
    await lock(b);
    await b.sw.evaluate(async () => {
      const { "ks:meta": m } = await chrome.storage.local.get("ks:meta");
      await chrome.storage.local.set({ "ks:meta": { ...m, session: { ...m.session, since: m.session.since - 86_400_000 } } });
    });
    const first = await b.popup();
    await until("the popup gets the number", relayed, "number");
    await first.close();
    await page.goto(b.url("?auth=open&from=card"));
    await until("the window leaves the proof", relayed, "proof");
    const then = await b.popup();
    await then.locator(".rows li").first().waitFor();
    await until("the sign-in is renewed", () => chrome.storage.local.get("ks:meta").then((s) => s["ks:meta"].session.since > Date.now() - 60_000));
    await then.close();
    assert.equal(await b.sw.evaluate(() => chrome.storage.session.get(null).then((s) => Object.keys(s).filter((k) => k.startsWith("ks:relay:")).length)), 0);
    await page.goto("https://openrouter.ai/settings/keys");
  });

  await b.check("the popup: search, Enter, copied", async () => {
    const p = await b.popup();
    await p.setViewportSize({ width: 392, height: 580 });
    await p.locator(".rows li").first().waitFor();
    assert.equal(await p.locator(".rows li").count(), 4);
    await b.shot(p, "50-popup");
    await p.keyboard.type("爬虫");
    assert.equal(await p.locator(".rows li").count(), 1);
    await b.shot(p, "51-popup-search");
    await p.keyboard.press("Enter");
    await p.getByText("已复制").waitFor();
    await b.ctx.grantPermissions(["clipboard-read"], { origin: BASE });
    const reader = await b.ctx.newPage();
    await reader.goto(BASE);
    await reader.bringToFront();
    assert.equal(await reader.evaluate(() => navigator.clipboard.readText()), KEYS.firecrawl);
    await reader.close();
    await p.close();
  });

  await b.check("turned off means off", async () => {
    const p = await b.popup("?full=1");
    await p.locator(".side").getByText("设置").click();
    await p.getByRole("switch", { name: "自动出现" }).click();
    await b.shot(p, "52-settings");
    await page.waitForTimeout(200);
    assert.deepEqual(await b.sw.evaluate(() => chrome.scripting.getRegisteredContentScripts()), []);
    await page.reload();
    await page.evaluate(() => (key[0] = key[0].replace("9f3a", "2d2d")));
    await makeKey(page, "x");
    await none(page);
    await p.close();
  });

  await b.check("the website has all of it", async () => {
    const p = await b.ctx.newPage();
    await p.goto(BASE);
    await p.getByRole("button", { name: "用恢复码打开" }).click();
    await p.getByLabel("恢复码").fill(code);
    await p.getByRole("button", { name: "打开", exact: true }).click();
    await p.getByRole("button", { name: "先不用" }).click();
    await p.locator(".rows li").filter({ hasText: "图片上传" }).click();
    await b.shot(p, "53-web");
    assert.equal(await p.locator(".rows li").count(), 4);
    await p.close();
  });

  await b.check("nothing readable was stored on disk or sent", async () => {
    const disk = await b.sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    const wire = b.sent.join("\n");
    assert.ok(disk.includes("ks:r:") && wire.length > 2000);
    for (const s of [...Object.values(KEYS), "博客摘要", "比价爬虫", "firecrawl", "个人", code]) {
      assert.ok(!disk.includes(s), `on disk: ${s.slice(0, 12)}`);
      assert.ok(!wire.includes(s), `sent: ${s.slice(0, 12)}`);
    }
  });
}

// ---------- the corners ----------

async function corners(b) {
  const { page, sw } = b;
  await b.check("saying yes in the popup works too", async () => {
    const p = await b.popup();
    await p.setViewportSize({ width: 392, height: 580 });
    await b.shot(p, "38-intro-popup");
    await p.getByRole("button", { name: "打开自动弹出" }).click();
    await p.getByRole("button", { name: "用 passkey 创建保险箱" }).waitFor();
    await p.close();
  });

  await b.check("the very first key, before there's a vault", async () => {
    await page.goto("https://openrouter.ai/settings/keys");
    await makeKey(page, "第一把");
    const c = await card(page);
    await b.shot(page, "60-first-key");
    const [win] = await Promise.all([b.ctx.waitForEvent("page"), c.getByRole("button", { name: "创建保险箱并存下它" }).click()]);
    // The window asks for a passkey as soon as it opens. Give it a device, then let it ask again.
    await b.passkeys(win);
    await win.reload();
    await win.getByTestId("recovery-code").waitFor();
    await b.shot(win, "61-first-code");
    await win.getByText("我已经把它存在安全的地方").click();
    await Promise.all([win.waitForEvent("close"), win.getByRole("button", { name: "进入保险箱" }).click()]);
    await c.getByText("收好了").waitFor();
    await gone(page);
  });

  await b.check("a site that allows no frames at all: the key waits behind the toolbar button", async () => {
    await page.goto("https://replicate.com/account/api-tokens");
    await page.locator("#copy").click();
    await page.waitForTimeout(4500);
    assert.equal(await sw.evaluate(() => chrome.action.getBadgeText({})), "1");
    await none(page, 0);
    const p = await b.popup();
    await p.setViewportSize({ width: 392, height: 580 });
    await p.getByText("Replicate").waitFor();
    await p.getByLabel(TITLE).fill("封面图");
    await b.shot(p, "62-popup-waiting");
    await p.getByRole("button", { name: "保存", exact: true }).click();
    await p.locator(".rows li").filter({ hasText: "封面图" }).waitFor();
    assert.equal(await sw.evaluate(() => chrome.action.getBadgeText({})), "");
    await p.close();
  });

  await b.check("a platform it has never heard of: nothing runs there until you turn it on", async () => {
    await page.goto("https://console.openhub.example/keys");
    await page.locator("#copy").click();
    await none(page);
    assert.equal(await page.evaluate(() => navigator.clipboard.writeText.toString().includes("native code")), true);
    const p = await b.popup("?full=1");
    await p.locator(".rows li").first().waitFor();
    await p.getByRole("button", { name: "添加" }).click();
    await p.getByLabel("Key", { exact: true }).fill(KEYS.openhub);
    await p.getByLabel(TITLE).fill("内部工具");
    await p.getByLabel("平台", { exact: true }).selectOption({ label: "其他平台…" });
    await p.getByLabel("平台名字").fill("OpenHub");
    await b.shot(p, "63-own-platform");
    await p.getByRole("button", { name: "保存", exact: true }).click();
    await p.locator(".rows li").filter({ hasText: "OpenHub" }).waitFor();
    await p.close();
  });

  await b.check("at the free limit the card keeps the key, and saves it once it's bought", async () => {
    let plan = { plan: "free", limit: 3 };
    await b.ctx.route(`${BASE}/api/plan`, (r) => r.fulfill({ json: plan }));
    await page.goto("https://openrouter.ai/settings/keys");
    await page.evaluate(() => (key[0] = key[0].replace("9f3a", "5f5f")));
    await makeKey(page, "第四把");
    const c = await card(page);
    await c.getByText("免费版已经存满了").waitFor();
    await c.getByRole("button", { name: "保存", exact: true }).click();
    await c.getByText("免费版最多存 3 把").waitFor();
    await b.shot(page, "65-card-full");
    plan = { plan: "lifetime", limit: null };
    await c.getByRole("button", { name: "我买好了" }).click();
    await c.getByText("收好了").waitFor();
    await gone(page);
    await b.ctx.unroute(`${BASE}/api/plan`);
  });

  await b.check("the page can't see into the card", async () => {
    await page.goto("https://openrouter.ai/settings/keys");
    await page.evaluate(() => (key[0] = key[0].replace("9f3a", "4f4f")));
    await makeKey(page, "偷看不到");
    await card(page);
    const seen = await page.evaluate(() => {
      const hosts = [...document.documentElement.children].filter((e) => e.popover);
      return { shadow: hosts.map((h) => h.shadowRoot), text: hosts.map((h) => h.innerHTML), frames: document.querySelectorAll("iframe").length, listed: performance.getEntriesByType("resource").filter((e) => e.name.includes("card.html")).length };
    });
    assert.deepEqual(seen.shadow, [null]);
    assert.deepEqual(seen.text, [""]);
    assert.equal(seen.frames, 0);
  });

  await b.check("the clipboard is cleared after the popup has closed", async () => {
    const p = await b.popup("?full=1");
    await p.locator(".side").getByText("设置").click();
    await p.getByLabel("复制后清空剪贴板").selectOption("15");
    await p.locator(".side").getByText("全部", { exact: true }).click();
    await p.locator(".rows li").filter({ hasText: "第一把" }).click();
    await p.locator(".key-line .btn").click();
    await p.getByText("15 秒后清空剪贴板").waitFor();
    await p.close();
    // The extension itself can't read the clipboard, so look from an ordinary page.
    await b.ctx.grantPermissions(["clipboard-read"], { origin: BASE });
    const reader = await b.ctx.newPage();
    await reader.goto(BASE);
    await reader.bringToFront();
    assert.equal(await reader.evaluate(() => navigator.clipboard.readText()), KEYS.openrouter);
    await reader.waitForTimeout(16_000);
    assert.equal((await reader.evaluate(() => navigator.clipboard.readText())).trim(), "");
    await reader.close();
  });

  await b.check("locking drops the session", async () => {
    const p = await b.popup("?full=1");
    await p.locator(".side").getByText("锁定").click();
    await p.getByRole("button", { name: "打开", exact: true }).waitFor();
    assert.deepEqual(await sw.evaluate(() => chrome.storage.session.get("ks:session")), {});
    await p.setViewportSize({ width: 392, height: 580 });
    await b.shot(p, "64-locked");
    await p.close();
  });
}

console.log("extension");
const only = process.argv[2];
await Promise.all(
  Object.entries({ everyday, corners }).filter(([n]) => !only || n === only).map(async ([name, run]) => {
    const b = await start(name);
    try {
      await run(b);
      await b.check("no errors", async () => assert.deepEqual(b.errors, []));
    } catch (e) {
      console.error(`\nFAILED [${name}] ${b.step}\n`, e, b.errors);
      for (const [i, p] of b.ctx.pages().entries()) await p.screenshot({ path: `/tmp/ext-fail-${name}-${i}.png` }).catch(() => {});
      process.exitCode = 1;
    } finally {
      await leaveNothing(await b.popup(), b.token);
      await b.ctx.close();
    }
  }),
);
if (!process.exitCode) console.log("all passed");
