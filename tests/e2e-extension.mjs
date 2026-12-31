/**
 * The built extension in real Chrome, signed in to the same local server as tests/e2e.mjs:
 *   npm run build:extension && npm run preview, then npm run test:e2e
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const BASE = "http://localhost:5173";
const SHOTS = process.env.SHOTS;
const EXT = resolve(import.meta.dirname, "../dist-extension");
const KEY = "sk-ant-api03-" + "Rk9vTm2xLb7QwZ4sYpC8".repeat(4) + "x7Qa";

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "tokenbox-ext-")), {
  channel: "chrome",
  headless: true,
  locale: "zh-CN",
  viewport: { width: 400, height: 600 },
  deviceScaleFactor: SHOTS ? 2 : 1,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--disable-features=DisableLoadExtensionCommandLineSwitch"],
});
ctx.setDefaultTimeout(8000);
let step = "";
const check = async (name, fn) => {
  step = name;
  await fn();
  console.log("  ok", name);
};
const errors = [];
const watch = (p) => {
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
};
const shot = async (p, f) => {
  if (!SHOTS) return;
  await p.locator(".toast").waitFor({ state: "detached" });
  await p.waitForTimeout(400);
  await p.screenshot({ path: join(SHOTS, `${f}.png`) });
};

try {
  console.log("extension");
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  const id = new URL(sw.url()).host;
  const url = (q = "") => `chrome-extension://${id}/popup.html${q}`;
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });

  let code = "";
  let authenticator;
  /** A window like the one the popup opens, with a virtual authenticator ready before the page loads. */
  const authWindow = async (intent) => {
    const [page] = await Promise.all([ctx.waitForEvent("page"), sw.evaluate(() => chrome.windows.create({ url: "about:blank", type: "popup", width: 440, height: 720 }))]);
    watch(page);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    authenticator = (
      await cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
      })
    ).authenticatorId;
    await page.goto(url(`?auth=${intent}`));
    return page;
  };

  await check("first run offers to open or create", async () => {
    const p = await ctx.newPage();
    watch(p);
    await p.goto(url());
    await p.getByRole("button", { name: "打开我的保险箱" }).waitFor();
    await shot(p, "30-ext-welcome");
    const [win] = await Promise.all([ctx.waitForEvent("page"), p.getByRole("button", { name: "打开我的保险箱" }).click()]);
    await win.waitForURL(/auth=open/);
    await win.close();
  });

  await check("create a vault in the sign-in window, using the site's passkey", async () => {
    const w = await authWindow("create");
    code = await w.getByTestId("recovery-code").getAttribute("aria-label");
    await shot(w, "31-ext-code");
    await w.getByText("我已经把它存在安全的地方").click();
    await Promise.all([w.waitForEvent("close"), w.getByRole("button", { name: "进入保险箱" }).click()]);
    assert.ok(authenticator);
  });

  const popup = async () => {
    const p = await ctx.newPage();
    watch(p);
    await p.goto(url());
    return p;
  };
  await check("the popup is already open; the key you selected on a page is waiting in it", async () => {
    await sw.evaluate((text) => chrome.storage.session.set({ "tb:capture": text }), KEY);
    const p = await popup();
    assert.equal(await p.getByLabel("平台").inputValue(), "anthropic");
    await p.getByLabel("它用来做什么").fill("从网页上右键存的");
    await shot(p, "32-ext-capture");
    await p.getByRole("button", { name: "保存", exact: true }).click();
    await p.locator(".detail .d-head").waitFor();
    await shot(p, "33-ext-detail");
    await p.getByRole("button", { name: "返回" }).click();
    await p.locator(".m-top .sync-synced").waitFor();
    await p.waitForTimeout(800);
    await shot(p, "34-ext-list");
    await p.close();
  });

  await check("the website sees what the extension saved", async () => {
    const w = await ctx.browser()?.newContext?.({ locale: "zh-CN" }).catch(() => null);
    const p = w ? await w.newPage() : await ctx.newPage();
    await p.goto(BASE);
    await p.getByRole("button", { name: "用恢复码打开" }).click();
    await p.getByLabel("恢复码").fill(code);
    await p.getByRole("button", { name: "打开", exact: true }).click();
    await p.getByRole("button", { name: "先不用" }).click();
    await p.getByText("从网页上右键存的").first().waitFor();
    await p.close();
  });

  await check("nothing readable in extension storage", async () => {
    const all = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    assert.ok(all.includes("tb:r:"));
    for (const s of ["x7Qa", "从网页上右键存的", "anthropic", code]) assert.ok(!all.includes(s), s);
  });

  await check("the clipboard is cleared after the popup has closed", async () => {
    const p = await popup();
    await p.locator(".tabs").getByText("设置").click();
    await p.getByLabel("复制后清空剪贴板").selectOption("15");
    await p.locator(".tabs").getByText("密钥").click();
    await p.getByRole("button", { name: "复制" }).first().click();
    await p.getByText("15 秒后清空剪贴板").waitFor();
    await p.close();
    // The extension itself can't read the clipboard, so look from an ordinary page.
    const reader = await ctx.newPage();
    await reader.goto(BASE);
    await reader.bringToFront();
    assert.equal(await reader.evaluate(() => navigator.clipboard.readText()), KEY);
    await reader.waitForTimeout(16_000);
    assert.equal((await reader.evaluate(() => navigator.clipboard.readText())).trim(), "");
    await reader.close();
  });

  await check("locks when the session is dropped, and locking drops it", async () => {
    const p = await popup();
    await p.locator(".m-top").getByRole("button", { name: "锁定" }).click();
    await p.getByRole("button", { name: "解锁" }).waitFor();
    assert.deepEqual(await sw.evaluate(() => chrome.storage.session.get("tb:session")), {});
    await shot(p, "35-ext-locked");
    await p.close();
  });

  await check("no errors", async () => assert.deepEqual(errors, []));
  console.log("all passed");
} catch (e) {
  console.error(`\nFAILED: ${step}\n`, e, errors);
  for (const [i, p] of ctx.pages().entries()) await p.screenshot({ path: `/tmp/ext-fail-${i}.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await ctx.close();
}
