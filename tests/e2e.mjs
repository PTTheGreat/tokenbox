/**
 * The whole thing in real Chrome, against the real server with a local database:
 *   npm run preview      (in one terminal)
 *   npm run test:e2e     (in another)
 * Chrome's virtual authenticator stands in for the passkey, PRF included.
 * SHOTS=dir also saves screenshots, and DARK=1 takes them in dark mode.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { leaveNothing } from "./live.mjs";

const BASE = process.env.BASE ?? "http://localhost:5173";
/** Extra switches for Chrome, for tests/rehearse.mjs. */
const EXTRA = process.env.CHROME_ARGS?.split("|") ?? [];
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const fake = (prefix, n, tail) => prefix + "Rk9vTm2xLb7QwZ4sYpC8nHd3JfGe6KuA1oXi5MtEr0VqWzSjBaNlPhDyUgOcIvT".repeat(3).slice(0, n - tail.length) + tail;
const KEYS = {
  claude: fake("sk-ant-api03-", 90, "x7Qa"),
  openai: fake("sk-proj-", 60, "9fKd"),
  openai2: fake("sk-proj-", 60, "Zb31"),
  deepseek: "sk-" + "0123456789abcdef0123456789ab41be",
  github: fake("ghp_", 36, "mW2s"),
};

const devices = [];
const browser = await chromium.launch({ channel: "chrome", args: EXTRA });
let step = "";
const check = async (name, fn) => {
  step = name;
  await fn();
  console.log("  ok", name);
};

async function device(name, opts = {}) {
  const { prf = true, ...rest } = opts;
  const ctx = await browser.newContext({ locale: "zh-CN", viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: process.env.DARK ? "dark" : "light", ...rest });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const d = { name, ctx, page, errors: [], wire: [], hosts: new Set() };
  page.on("console", (m) => m.type() === "error" && !/ERR_INTERNET_DISCONNECTED|status of 4/.test(m.text()) && d.errors.push(m.text()));
  page.on("pageerror", (e) => d.errors.push(e.message));
  page.on("request", (r) => {
    d.hosts.add(new URL(r.url()).host);
    if (r.postData()) d.wire.push(r.postData());
    d.token = r.headers().authorization ?? d.token;
  });
  d.cdp = await ctx.newCDPSession(page);
  await d.cdp.send("WebAuthn.enable");
  d.auth = (
    await d.cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: prf, defaultBackupEligibility: true, defaultBackupState: true },
    })
  ).authenticatorId;
  d.shot = async (file, o) => {
    if (!SHOTS) return;
    await page.locator(".toast").waitFor({ state: "detached" });
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(SHOTS, `${file}.png`), ...o });
  };
  // Runs before app code: remember every PRF output so we can prove none was ever sent.
  await page.addInitScript(() => {
    window.__prf = [];
    addEventListener("click", () => (window.__clicked = performance.now()), true);
    for (const m of ["create", "get"]) {
      const real = navigator.credentials[m].bind(navigator.credentials);
      navigator.credentials[m] = async (o) => {
        window.__wait = performance.now() - window.__clicked;
        const c = await real(o);
        const r = c?.getClientExtensionResults?.().prf?.results?.first;
        if (r) window.__prf.push(btoa(String.fromCharCode(...new Uint8Array(r))));
        return c;
      };
    }
  });
  devices.push(d);
  return d;
}

const paste = (page, text) =>
  page.evaluate((s) => {
    const data = new DataTransfer();
    data.setData("text/plain", s);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

async function addKey(page, key, { title, tags = [] }) {
  await paste(page, key);
  await page.getByLabel("它用来做什么").fill(title);
  for (const tag of tags) {
    const have = page.locator(".editor .picker").getByRole("button", { name: tag, exact: true });
    if (await have.count()) await have.click();
    else {
      await page.locator(".editor .picker").getByRole("button", { name: "加标签" }).click();
      await page.locator(".editor .picker input").fill(tag);
      await page.keyboard.press("Enter");
    }
  }
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.locator(".detail .d-head").waitFor();
}
/** Every answer from the server takes three seconds, as it can on a bad day. */
async function slowly(d, fn) {
  const api = "**/api/**";
  await d.ctx.route(api, async (r) => {
    await new Promise((ok) => setTimeout(ok, 3000));
    await r.continue().catch(() => {});
  });
  await fn();
  await d.ctx.unrouteAll({ behavior: "wait" });
}
/** The browser was asked for the passkey on the click itself, without waiting for the server. */
async function atOnce(page) {
  const wait = await page.evaluate(() => window.__wait);
  assert.ok(wait < 250, `the passkey prompt came ${Math.round(wait)} ms after the click`);
}
/** What the device keeps about its vault. `aged` makes its sign-in a day older first. */
const meta = (page, aged) =>
  page.evaluate(async (aged) => {
    const ask = (r) => new Promise((ok) => (r.onsuccess = () => ok(r.result)));
    const store = (await ask(indexedDB.open("keysquirrel"))).transaction("meta", "readwrite").objectStore("meta");
    const m = await ask(store.get("vault"));
    if (aged) m.session.since -= 86_400_000;
    await ask(store.put(m, "vault"));
    return m;
  }, aged);
const synced = (page) => page.locator(".sync-synced:visible").filter({ hasNotText: "待同步" }).first().waitFor();
const row = (page, text) => page.locator(".rows li").filter({ hasText: text });
/** Keep "switching back to the tab", which syncs straight away, until the other device's change shows up. */
async function arrives(page, locator, state = "visible") {
  for (let i = 0; ; i++) {
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    try {
      return await locator.waitFor({ state, timeout: 500 });
    } catch (e) {
      if (i === 11) throw e;
    }
  }
}

try {
  const a = await device("laptop");
  let code = "";

  console.log("first device");
  await check("the vault's own address shows the front page when there is no vault", async () => {
    await a.page.goto(`${BASE}/app`);
    await a.page.getByRole("button", { name: "用 passkey 创建保险箱" }).first().waitFor();
    assert.equal(new URL(a.page.url()).pathname, "/");
  });

  await check("create a vault with a passkey and see the recovery code once", async () => {
    await a.page.goto(BASE);
    await a.shot("01-landing");
    await a.page.getByRole("button", { name: "服务器看到的" }).click();
    await a.page.waitForTimeout(700);
    await a.shot("02-landing-server");
    await slowly(a, async () => {
      await a.page.locator(".l-hero").getByRole("button", { name: "用 passkey 创建保险箱" }).click();
      code = await a.page.getByTestId("recovery-code").getAttribute("aria-label");
      await atOnce(a.page);
    });
    assert.match(code, /^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
    const enter = a.page.getByRole("button", { name: "进入保险箱" });
    assert.equal(await enter.isDisabled(), true);
    await a.shot("03-recovery-code");
    await a.page.getByText("我已经把它存在安全的地方").click();
    await enter.click();
    await a.page.getByText("还没有 key").waitFor();
    await a.shot("04-empty");
  });

  await check("paste keys anywhere; the provider is recognised", async () => {
    await paste(a.page, KEYS.claude);
    assert.equal(await a.page.getByLabel("平台").inputValue(), "anthropic");
    await a.page.getByLabel("它用来做什么").fill("客服机器人");
    await a.shot("05-add");
    await a.page.getByRole("button", { name: "取消" }).click();
    await a.page.getByRole("button", { name: "放弃" }).click();
    await addKey(a.page, KEYS.deepseek, { title: "字幕翻译脚本", tags: ["个人"] });
    await addKey(a.page, KEYS.github, { title: "自动发布版本", tags: ["个人", "开源"] });
    await addKey(a.page, KEYS.openai, { title: "博客的自动摘要", tags: ["个人"] });
    await addKey(a.page, KEYS.claude, { title: "客服机器人", tags: ["工作"] });
    await synced(a.page);
    assert.equal(await a.page.locator(".rows li").count(), 4);
    await a.shot("06-vault");
  });

  await check("search by the last four characters, then copy", async () => {
    await a.page.getByLabel("搜索").fill("41be");
    assert.equal(await a.page.locator(".rows li").count(), 1);
    await a.page.locator(".rows .row-main").click();
    await a.page.locator(".key-line .btn").click();
    assert.equal(await a.page.evaluate(() => navigator.clipboard.readText()), KEYS.deepseek);
    await a.page.getByLabel("搜索").fill("");
  });

  console.log("second device");
  const b = await device("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await check("open with the recovery code; a wrong one is refused", async () => {
    await b.page.goto(BASE);
    await b.shot("20-m-landing");
    await b.page.getByRole("button", { name: "用恢复码打开" }).click();
    await b.page.getByLabel("恢复码").fill("A".repeat(32));
    await b.page.getByRole("button", { name: "打开", exact: true }).click();
    await b.page.getByText("恢复码不对").waitFor();
    await b.page.getByLabel("恢复码").fill(code.toLowerCase().replaceAll("-", ""));
    await b.page.getByRole("button", { name: "打开", exact: true }).click();
    await b.page.getByText("在这台设备上加一个 passkey？").waitFor();
    await b.shot("21-m-add-passkey");
    await b.page.getByRole("button", { name: "添加 passkey" }).click();
    await row(b.page, "客服机器人").waitFor();
    assert.equal(await b.page.locator(".rows li").count(), 4);
    await b.shot("22-m-vault");
  });

  await check("lock, then open with the passkey just added", async () => {
    await b.page.locator(".m-top").getByRole("button", { name: "锁定" }).click();
    await b.page.getByRole("button", { name: "打开", exact: true }).waitFor();
    await b.shot("23-m-locked");
    await b.page.getByRole("button", { name: "打开", exact: true }).click();
    await row(b.page, "客服机器人").waitFor();
  });

  await check("an edit on the phone reaches the laptop, and the other way round", async () => {
    await row(b.page, "自动发布版本").locator(".row-main").click();
    await b.shot("24-m-detail");
    await b.page.getByRole("button", { name: "编辑" }).click();
    await b.page.getByLabel("它用来做什么").fill("手机上改过的名字");
    await b.page.getByRole("button", { name: "保存", exact: true }).click();
    await b.page.getByRole("button", { name: "返回" }).click();
    await synced(b.page);
    await arrives(a.page, row(a.page, "手机上改过的名字"));

    await row(a.page, "字幕翻译脚本").locator(".row-main").click();
    await a.page.locator(".d-bar").getByRole("button", { name: "删除" }).click();
    await a.page.locator("dialog").getByRole("button", { name: "删除", exact: true }).click();
    await synced(a.page);
    await arrives(b.page, row(b.page, "字幕翻译脚本"), "detached");
  });

  await check("both replace the same key while offline: neither key is lost", async () => {
    const replace = async (d, key) => {
      await row(d.page, "博客的自动摘要").locator(".row-main").click();
      await d.page.getByRole("button", { name: "编辑" }).click();
      await d.page.getByLabel("Key", { exact: true }).fill(key);
      await d.page.getByRole("button", { name: "保存", exact: true }).click();
      await d.page.locator(".detail .d-head").waitFor();
    };
    await a.ctx.setOffline(true);
    await b.ctx.setOffline(true);
    await replace(a, KEYS.openai2);
    const third = fake("sk-proj-", 60, "Qq88");
    await replace(b, third);
    await a.page.locator(".sync-offline:visible").waitFor();
    await a.ctx.setOffline(false);
    await synced(a.page);
    await b.ctx.setOffline(false);
    await b.page.getByRole("button", { name: "返回" }).click();
    await synced(b.page);
    await arrives(a.page, a.page.locator(".detail").getByText("sk-proj-••••Zb31"));
    const text = await a.page.locator(".detail").innerText();
    for (const tail of ["Qq88", "Zb31", "9fKd"]) assert.ok(text.includes(tail), `${tail} is still there`);
    await a.shot("07-history");
  });

  console.log("coming back");
  await check("reload and unlock with one touch", async () => {
    await a.page.reload();
    await a.page.getByRole("button", { name: "打开", exact: true }).waitFor();
    await a.shot("08-locked");
    await a.page.getByRole("button", { name: "打开", exact: true }).click();
    await row(a.page, "客服机器人").waitFor();
  });

  await check("the front page introduces it to everyone, and opens the vault with one touch", async () => {
    await a.page.goto(BASE);
    await a.page.getByRole("heading", { name: "Chrome 插件" }).waitFor();
    assert.equal(await a.page.getByRole("button", { name: "用 passkey 创建保险箱" }).count(), 0);
    await a.shot("09-front");
    await a.page.locator(".l-hero").getByRole("button", { name: "打开我的保险箱" }).click();
    await row(a.page, "客服机器人").waitFor();
    assert.equal(new URL(a.page.url()).pathname, "/app");
  });

  await check("the extension to try is there, for this very site", async () => {
    const { status, head, type } = await a.page.evaluate(() =>
      fetch("/download/keysquirrel-extension.zip").then(async (r) => ({ status: r.status, type: r.headers.get("content-type"), head: [...new Uint8Array(await r.arrayBuffer()).slice(0, 2)] })),
    );
    assert.deepEqual([status, type, head], [200, "application/zip", [0x50, 0x4b]]);
  });

  await check("on a slow network it opens at once, and syncs after", async () => {
    await addKey(b.page, fake("gsk_", 52, "slo1"), { title: "网慢时到的" });
    await b.page.getByRole("button", { name: "返回" }).click();
    await synced(b.page);
    await a.page.reload();
    await slowly(a, async () => {
      await a.page.getByRole("button", { name: "打开", exact: true }).click();
      await row(a.page, "客服机器人").waitFor({ timeout: 1500 });
      await atOnce(a.page);
      await row(a.page, "网慢时到的").waitFor();
      await synced(a.page);
    });
    await row(b.page, "网慢时到的").locator(".row-main").click();
    await b.page.locator(".d-bar").getByRole("button", { name: "删除" }).click();
    await b.page.locator("dialog").getByRole("button", { name: "删除", exact: true }).click();
    await synced(b.page);
    await arrives(a.page, row(a.page, "网慢时到的"), "detached");
  });

  await check("the same touch renews the sign-in, and the old one stops working", async () => {
    const old = a.token;
    await meta(a.page, "aged");
    await a.page.reload();
    await a.page.waitForResponse((r) => r.url().endsWith("/login/options"));
    await a.page.getByRole("button", { name: "打开", exact: true }).click();
    await row(a.page, "客服机器人").waitFor();
    await a.page.waitForResponse((r) => r.url().endsWith("/logout"));
    const status = (token) => a.page.evaluate((authorization) => fetch("/api/sync?since=0", { headers: { authorization } }).then((r) => r.status), token);
    assert.equal(await status(old), 401);
    await arrives(a.page, a.page.locator(".sync-synced:visible").first());
    assert.ok((await meta(a.page)).session.since > Date.now() - 60_000);
  });

  await check("works with no network at all: app, unlock and edits", async () => {
    await a.page.evaluate(() => navigator.serviceWorker.ready);
    await a.page.waitForTimeout(500);
    await a.ctx.setOffline(true);
    await a.page.reload();
    await a.page.getByRole("button", { name: "打开", exact: true }).click();
    await row(a.page, "客服机器人").waitFor();
    await addKey(a.page, fake("gsk_", 52, "off1"), { title: "断网时存的" });
    await a.ctx.setOffline(false);
    await synced(a.page);
    await arrives(b.page, row(b.page, "断网时存的"));
  });

  await check("locking in one tab locks the others", async () => {
    const tab = await a.ctx.newPage();
    await tab.goto(`${BASE}/app`);
    await tab.getByRole("button", { name: "打开", exact: true }).waitFor();
    await tab.evaluate(() => new BroadcastChannel("keysquirrel").postMessage({ type: "locked" }));
    await a.page.getByRole("button", { name: "打开", exact: true }).click();
    await row(a.page, "客服机器人").waitFor();
    await tab.close();
  });

  await check("check-up finds what needs attention", async () => {
    await addKey(a.page, KEYS.claude, { title: "" });
    await a.page.locator(".side").getByText("体检").click();
    await a.page.getByText("存了不止一次").waitFor();
    await a.page.locator(".group h2.unnamed").waitFor();
    await a.shot("09-health");
  });

  await check("import a .env file by pasting it", async () => {
    await a.page.locator(".side").getByText("全部", { exact: true }).click();
    await paste(a.page, `# app\nGEMINI_API_KEY=AIza${"x".repeat(35)}\nexport OPENROUTER_API_KEY="sk-or-v1-${"a1b2c3d4".repeat(8)}"\nNODE_ENV=production\n`);
    await a.page.locator("dialog").waitFor();
    await a.shot("10-env");
    await a.page.locator("dialog").getByRole("button", { name: "保存 2 把" }).click();
    await a.page.waitForTimeout(300);
    await row(a.page, "GEMINI_API_KEY").waitFor();
    await synced(a.page);
  });

  await check("at the free limit: said beforehand, nothing held back, and lifted once it's bought", async () => {
    const { page } = a;
    const all = page.locator(".side .nav").filter({ hasText: "全部" }).locator("em");
    const had = Number(await all.textContent()) + Number((await page.locator(".side .nav").filter({ hasText: "已归档" }).locator("em").allTextContents())[0] ?? 0);
    // The sale hasn't started, so the answer it will give then is given here.
    let plan = { plan: "free", limit: had + 1 };
    await a.ctx.route("**/api/plan", (r) => r.fulfill({ json: plan }));
    await page.reload();
    await page.getByRole("button", { name: "打开", exact: true }).click();
    await page.getByText("免费版还能存 1 把").waitFor();
    await a.shot("13-limit-near");
    await addKey(page, fake("sk-proj-", 60, "Lm01"), { title: "最后一把" });
    await page.locator(".add-site").getByText(`免费版最多存 ${had + 1} 把`).waitFor();

    await paste(page, fake("sk-proj-", 60, "Lm02"));
    await page.locator("dialog").getByText("一次买断").waitFor();
    await a.shot("14-limit-full");
    await page.locator("dialog").getByRole("button", { name: "我买好了" }).click();
    await page.getByText("还没有查到").waitFor();
    await page.keyboard.press("Escape");
    await paste(page, `A_KEY=${fake("sk-proj-", 60, "Lm03")}\nB_KEY=${fake("sk-proj-", 60, "Lm04")}\n`);
    await page.locator("dialog").getByText("免费版已经存满了").waitFor();
    assert.ok(await page.locator("dialog").getByRole("button", { name: "保存 2 把" }).isDisabled());
    await page.locator("dialog").getByRole("button", { name: "取消" }).click();

    // What's there can still be copied, changed and deleted.
    await row(page, "最后一把").locator(".row-main").click();
    await page.getByRole("button", { name: "编辑" }).click();
    await page.getByLabel("它用来做什么").fill("改过名的最后一把");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await row(page, "改过名的最后一把").locator(".row-copy").click();
    await page.getByText("已复制").waitFor();

    await page.locator(".side").getByText("设置").click();
    await page.getByText(`免费版，已存 ${had + 1} / ${had + 1} 把`).waitFor();
    await a.shot("15-limit-settings");
    await page.getByRole("button", { name: "看看终身版" }).click();
    plan = { plan: "lifetime", limit: null };
    await page.locator("dialog").getByRole("button", { name: "我买好了" }).click();
    await page.getByText("已经解锁").waitFor();
    await page.getByText("不限数量，网页").waitFor();
    await page.locator(".side").getByText("全部", { exact: true }).click();
    await addKey(page, fake("sk-proj-", 60, "Lm05"), { title: "解锁后的" });
    for (const name of ["解锁后的", "改过名的最后一把"]) {
      await row(page, name).locator(".row-main").click();
      await page.locator(".d-bar").getByRole("button", { name: "删除" }).click();
      await page.locator("dialog").getByRole("button", { name: "删除", exact: true }).click();
      await row(page, name).waitFor({ state: "detached" });
    }
    await synced(page);
    await a.ctx.unrouteAll({ behavior: "wait" });
  });

  console.log("ways in");
  await check("new recovery code kills the old one", async () => {
    await a.page.locator(".side").getByText("设置").click();
    await a.page.locator(".set-row.sub").nth(1).waitFor();
    await a.shot("11-settings");
    await a.page.getByRole("button", { name: "换一个" }).click();
    await a.page.locator("dialog").getByRole("button", { name: "换一个" }).click();
    const fresh = await a.page.locator("dialog").getByTestId("recovery-code").getAttribute("aria-label");
    assert.notEqual(fresh, code);
    await a.page.getByText("我已经把它存在安全的地方").click();
    await a.page.locator("dialog footer, dialog .btn.big").last().click();
    const c = await device("old code");
    await c.page.goto(BASE);
    await c.page.getByRole("button", { name: "用恢复码打开" }).click();
    for (const [value, ok] of [[code, false], [fresh, true]]) {
      await c.page.getByLabel("恢复码").fill(value);
      await c.page.getByRole("button", { name: "打开", exact: true }).click();
      await c.page.getByText(ok ? "在这台设备上加一个 passkey？" : "恢复码不对").waitFor();
    }
    await c.ctx.close();
    code = fresh;
  });

  await check("export a backup and read it back with the recovery code", async () => {
    const [dl] = await Promise.all([a.page.waitForEvent("download"), a.page.getByRole("button", { name: "导出加密备份" }).click()]);
    const file = await dl.path();
    const raw = readFileSync(file, "utf8");
    assert.ok(!raw.includes("x7Qa") && !raw.includes("客服机器人"));
    await a.page.locator('input[type="file"]').setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(raw) });
    await a.page.getByLabel("输入这份备份对应的恢复码").fill(code);
    await a.page.locator("dialog").getByRole("button", { name: "导入", exact: true }).click();
    await a.page.getByText("备份里没有更新的内容").waitFor();
  });

  await check("removing the phone's passkey signs the phone out and stops it signing in", async () => {
    const phone = (await b.cdp.send("WebAuthn.getCredentials", { authenticatorId: b.auth })).credentials;
    assert.equal(phone.length, 1);
    await a.page.locator(".set-row.sub").nth(1).getByRole("button", { name: "移除" }).click();
    await a.page.locator("dialog").getByRole("button", { name: "移除" }).click();
    await a.page.locator(".set-row.sub").nth(1).waitFor({ state: "detached" });
    await arrives(b.page, b.page.locator(".sync-signed-out:visible"));
    await b.page.locator(".sync-signed-out:visible").click();
    await b.page.getByText("对应的保险箱已经不在了").waitFor();
    await b.page.getByRole("button", { name: "打开", exact: true }).waitFor();
    assert.deepEqual((await meta(b.page)).keyWraps, {});
  });

  // No screen uses these yet, so the server is asked directly, with the sign-in that was just confirmed.
  await check("the account can hold another vault, and deleting one takes its records and no others", async () => {
    const seen = await a.page.evaluate(async (authorization) => {
      const api = async (method, path, body) => {
        const r = await fetch(`/api${path}`, { method, headers: { authorization, "content-type": "application/json" }, body: body && JSON.stringify(body) });
        return { status: r.status, ...(await r.json()) };
      };
      const id = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, "-").replace(/\//g, "_").slice(0, 22);
      const sealed = { iv: "AAAAAAAAAAAAAAAA", ct: "A".repeat(32) };
      const count = async (at) => ((r) => r.records?.length ?? r.error)(await api("GET", `/sync?since=0${at}`));
      const first = await count("");
      const [x, y] = [id(), id()];
      for (const v of [x, y]) {
        await api("POST", "/vaults", { id: v, keyWrap: sealed });
        await api("POST", `/sync?vault=${v}`, { records: [{ id: "a", rev: 1, ...sealed }] });
      }
      const held = [await count(`&vault=${x}`), await count(`&vault=${y}`)];
      const left = (await api("DELETE", `/vaults/${x}`)).vaults.map((v) => v.id === y);
      const gone = await count(`&vault=${x}`);
      // The same id again starts empty: nothing was left behind.
      await api("POST", "/vaults", { id: x, keyWrap: sealed });
      return { held, left, gone, again: await count(`&vault=${x}`), kept: await count(`&vault=${y}`), same: (await count("")) === first && first > 0 };
    }, a.token);
    assert.deepEqual(seen, { held: [1, 1], left: [true], gone: "unknown-vault", again: 0, kept: 1, same: true });
  });

  console.log("a passkey provider without PRF");
  await check("explains itself and leaves no half-made vault", async () => {
    const old = await device("no prf", { prf: false });
    await old.page.goto(BASE);
    await old.page.locator(".l-hero").getByRole("button", { name: "用 passkey 创建保险箱" }).click();
    await old.page.getByText("还不能用来打开保险箱").waitFor();
    await old.ctx.close();
  });

  console.log("before any script has run");
  await check("the front page can be read, in your language, and breaks no rule of its own", async () => {
    for (const [locale, text, other] of [["zh-CN", "我们打不开你的保险箱", "We can't open your vault"], ["en-US", "We can't open your vault", "我们打不开你的保险箱"]]) {
      const d = await device(`still ${locale}`, { locale, serviceWorkers: "block" });
      await d.page.route("**/assets/*.js", () => {});
      await d.page.goto(BASE, { waitUntil: "commit" });
      await d.page.getByText(text).waitFor();
      assert.equal(await d.page.getByText(other).isVisible(), false);
      assert.deepEqual(d.errors, []);
      await d.ctx.close();
    }
  });

  console.log("being found");
  await check("each language has an address of its own, whatever the browser speaks", async () => {
    for (const [path, locale, title] of [["/zh", "en-US", "我们打不开你的保险箱"], ["/en", "zh-CN", "We can't open your vault"]]) {
      const d = await device(path, { locale });
      await d.page.goto(BASE + path);
      await d.page.locator("#still").waitFor({ state: "detached" });
      await d.page.getByRole("heading", { name: title }).waitFor();
      assert.equal(new URL(d.page.url()).pathname, path);
      const found = await d.page.evaluate(() => ({
        canonical: document.querySelector("link[rel=canonical]").href,
        others: [...document.querySelectorAll("link[hreflang]")].map((l) => [l.hreflang, new URL(l.href).pathname]),
        app: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)["@type"],
      }));
      assert.equal(new URL(found.canonical).pathname, path);
      assert.deepEqual(found.others, [["x-default", "/"], ["zh-CN", "/zh"], ["en", "/en"]]);
      assert.equal(found.app, "SoftwareApplication");
      // The language button goes to the other one's address.
      await d.page.locator(".l-top").getByRole("button", { name: path === "/zh" ? "English" : "中文" }).click();
      await d.page.waitForURL(BASE + (path === "/zh" ? "/en" : "/zh"));
      assert.deepEqual(d.errors, []);
      await d.ctx.close();
    }
  });

  await check("search engines get real files, and a real 404", async () => {
    const d = await device("robot", { serviceWorkers: "block" });
    await d.page.goto(BASE);
    const get = (path) =>
      d.page.evaluate(async (p) => {
        const r = await fetch(p);
        return { status: r.status, type: r.headers.get("content-type").split(";")[0], text: await r.text() };
      }, path);
    const [robots, map, llms, app, gone] = await Promise.all(["/robots.txt", "/sitemap.xml", "/llms.txt", "/app", "/no-such-page"].map(get));
    assert.deepEqual([robots.status, robots.type], [200, "text/plain"]);
    assert.match(robots.text, /^Sitemap: https:\/\/\S+\/sitemap\.xml$/m);
    assert.deepEqual([map.status, llms.status, llms.type], [200, 200, "text/plain"]);
    const listed = [...map.text.matchAll(/<loc>([^<]+)</g)].map((m) => new URL(m[1]).pathname);
    assert.deepEqual(listed, ["/", "/zh", "/en", "/privacy", "/security", "/support", "/security-details"]);
    for (const page of await Promise.all(listed.map(get))) {
      assert.equal(page.status, 200);
      assert.match(page.text, /<meta name="description"[\s\S]*<link rel="canonical"/);
      assert.doesNotMatch(page.text, /noindex/);
    }
    assert.match(app.text, /noindex/);
    assert.equal(gone.status, 404);
    await d.ctx.close();
  });

  console.log("privacy");
  await check("nothing readable, and no PRF output, was ever sent or stored", async () => {
    const secrets = [...Object.values(KEYS), "客服机器人", "手机上改过的名字", "断网时存的", "开源", "anthropic", code, code.replaceAll("-", "")];
    const prf = (await Promise.all([a, b].map((d) => d.page.evaluate(() => window.__prf)))).flat();
    assert.ok(prf.length >= 2);
    const urlSafe = prf.map((p) => p.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
    const wire = [a, b].flatMap((d) => d.wire).join("\n");
    assert.ok(wire.length > 5000);
    for (const s of [...secrets, ...prf, ...urlSafe]) assert.ok(!wire.includes(s), `sent: ${s.slice(0, 12)}…`);

    const local = await a.page.evaluate(async () => {
      const db = await new Promise((r) => (indexedDB.open("keysquirrel").onsuccess = (e) => r(e.target.result)));
      const all = (s) => new Promise((r) => (db.transaction(s).objectStore(s).getAll().onsuccess = (e) => r(e.target.result)));
      return JSON.stringify([await all("meta"), await all("records"), { ...localStorage }]);
    });
    for (const s of [...secrets, ...prf, a.token.slice("Bearer ".length)]) assert.ok(!local.includes(s), `on disk: ${s.slice(0, 12)}…`);

    const files = [];
    const walk = (dir) => readdirSync(dir).forEach((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : files.push(join(dir, f))));
    walk(".cloudflare/state/v3/d1");
    const db = Buffer.concat(files.map((f) => readFileSync(f)));
    assert.ok(db.includes("recovery_hash"), "found the database");
    for (const s of [...secrets, ...prf, ...urlSafe]) assert.ok(!db.includes(s), `in the database: ${s.slice(0, 12)}…`);
  });
  await check("no other host contacted, no console errors", async () => {
    for (const d of [a, b]) {
      assert.deepEqual([...d.hosts].filter((h) => h && h !== new URL(BASE).host), []);
      assert.deepEqual(d.errors, [], d.name);
    }
  });

  await check("delete everything", async () => {
    await a.page.getByRole("button", { name: "删除", exact: true }).click();
    await a.page.getByLabel("输入“删除”确认").fill("删除");
    await a.page.getByRole("button", { name: "全部删除" }).click();
    await a.page.locator(".l-hero").getByRole("button", { name: "用 passkey 创建保险箱" }).waitFor();
  });
  console.log("all passed");
} catch (e) {
  console.error(`\nFAILED: ${step}\n`, e);
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `/tmp/e2e-fail-${i}.png` }).catch(() => {});
  for (const d of devices) await leaveNothing(d.page, d.token);
  process.exitCode = 1;
} finally {
  await browser.close();
}
