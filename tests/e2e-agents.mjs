/**
 * Keys for programs in the terminal: the tool as people install it from the site, a real browser, and the real server.
 * Runs like tests/e2e.mjs, against the preview or, with BASE, the site itself. docs/agents.md says how it all works.
 */
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { leaveNothing } from "./live.mjs";

const BASE = process.env.BASE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const fake = (prefix, n, tail) => prefix + "Rk9vTm2xLb7QwZ4sYpC8nHd3JfGe6KuA1oXi5MtEr0VqWzSjBaNlPhDyUgOcIvT".repeat(3).slice(0, n - tail.length) + tail;
const SCRAPE = fake("fc-", 35, "41be");
const KEYS = { blog: fake("sk-proj-", 60, "9fKd"), bot: fake("sk-proj-", 60, "Zb31"), claude: fake("sk-ant-api03-", 90, "x7Qa"), github: fake("ghp_", 36, "mW2s") };
const NEW_BLOG = fake("sk-proj-", 60, "New1");

// ---------- a computer with nothing on it ----------

const home = mkdtempSync(join(tmpdir(), "keysquirrel-e2e-"));
const bin = join(home, "bin");
mkdirSync(bin);
/** An agent that says what it was given, and remembers how it was set up. */
writeFileSync(join(bin, "claude"), `#!/bin/sh\nif [ "$1" = mcp ]; then echo "$@" >> "${join(home, "claude-mcp")}"; exit 0; fi\necho "anthropic=$ANTHROPIC_API_KEY openai=$OPENAI_API_KEY"\n`);
chmodSync(join(bin, "claude"), 0o755);
execFileSync("npm", ["install", "-g", "--silent", "--prefix", home, `${BASE}/download/keysquirrel.tgz`], { stdio: "inherit" });
const PROGRAM = join(home, "bin", "keysquirrel");
const ENV = { ...process.env, HOME: home, PATH: `${bin}:${join(home, "bin")}:${process.env.PATH}`, LANG: "zh_CN.UTF-8", LC_ALL: "", XDG_STATE_HOME: "", CODEX_HOME: "", KEYSQUIRREL_NO_BROWSER: "1", ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "", GITHUB_TOKEN: "" };
const FILE = process.platform === "darwin" ? join(home, "Library/Application Support/KeySquirrel/computer.json") : join(home, ".local/state/keysquirrel/computer.json");

/** The browser gets through and the terminal doesn't, as when only one of them knows the proxy. */
const OFFLINE = { NODE_OPTIONS: `--import "data:text/javascript,globalThis.fetch=()=>Promise.reject(new Error())"`, HTTPS_PROXY: "", https_proxy: "" };

const ks = (args, env = {}) =>
  new Promise((ok) => execFile(PROGRAM, args, { env: { ...ENV, ...env }, timeout: 40_000 }, (e, out, err) => ok({ code: e ? e.code : 0, out, err })));
const good = async (args, env) => {
  const r = await ks(args, env);
  assert.equal(r.code, 0, r.err || r.out);
  return r.out;
};
/** As if half a minute had gone by since it last asked. */
const later = () => writeFileSync(FILE, JSON.stringify({ ...JSON.parse(readFileSync(FILE, "utf8")), checkedAt: 0 }));
const print = (...names) => ["--show", "--", "node", "-p", `JSON.stringify(${JSON.stringify(names)}.map((n) => process.env[n] ?? null))`];
const noValues = (s) => [...Object.values(KEYS), NEW_BLOG, SCRAPE].forEach((k) => assert.ok(!s.includes(k.slice(0, 24)), "no key is shown"));

// ---------- the browser ----------

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? "chrome", args: process.env.CHROME_ARGS?.split("|") ?? [] });
const ctx = await browser.newContext({ locale: "zh-CN", viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: process.env.DARK ? "dark" : "light" });
ctx.setDefaultTimeout(8000);
const page = await ctx.newPage();
const errors = [];
const wire = [];
let token;
page.on("console", (m) => m.type() === "error" && !/status of 4/.test(m.text()) && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => {
  if (r.postData()) wire.push(r.postData());
  wire.push(r.url().startsWith(BASE) ? r.url() : "");
  token = r.headers().authorization ?? token;
});
const cdp = await ctx.newCDPSession(page);
await cdp.send("WebAuthn.enable");
await cdp.send("WebAuthn.addVirtualAuthenticator", {
  options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true, defaultBackupEligibility: true, defaultBackupState: true },
});

const shot = async (file) => {
  if (!SHOTS) return;
  await page.locator(".toast").waitFor({ state: "detached" });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(SHOTS, `${file}.png`) });
};
const button = (name) => page.getByRole("button", { name, exact: true });
const dialog = page.locator("dialog");
const synced = () => page.locator(".sync-synced:visible").filter({ hasNotText: "待同步" }).first().waitFor();
const add = async (key, title) => {
  await page.evaluate((s) => {
    const data = new DataTransfer();
    data.setData("text/plain", s);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, key);
  await page.getByLabel("它用来做什么").fill(title);
  await button("保存").click();
  await page.locator(".detail .d-head").waitFor();
};
const nav = (name) => page.locator(".side").getByText(name, { exact: true }).click();
const open = async () => {
  await button("打开").click();
  await page.locator(".shell").waitFor();
};

const started = [];
/** Starts the tool, and gives the address it would open and a promise of how it ends. */
async function connect(env = {}) {
  const child = spawn(PROGRAM, ["connect"], { env: { ...ENV, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  started.push(child);
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  const end = new Promise((ok) => child.on("close", (code) => ok({ code, out, err })));
  const url = await new Promise((ok, fail) => {
    child.stderr.on("data", (d) => {
      err += d;
      const found = err.match(/^(http\S+#connect=\S+)$/m);
      if (found) ok(found[1]);
    });
    setTimeout(() => fail(new Error(`no address: ${out} ${err}`)), 10_000).unref();
  });
  // A tool built for the real site would take the browser there, and leave a test vault behind.
  assert.ok(url.startsWith(`${BASE}/`), `the tool belongs to ${new URL(url).origin}, not ${BASE}`);
  return { url, end, child };
}

/** An agent's side of the protocol: `say` is one request, `asked` the address the browser would open. */
function agent(name) {
  const child = spawn(PROGRAM, ["mcp"], { env: ENV, stdio: ["pipe", "pipe", "pipe"] });
  started.push(child);
  const open = new Map();
  let [n, rest, err] = [0, "", ""];
  child.stdout.on("data", (d) => {
    const lines = (rest + d).split("\n");
    rest = lines.pop();
    for (const m of lines.map((l) => JSON.parse(l))) open.get(m.id)?.(m);
  });
  child.stderr.on("data", (d) => (err += d));
  const say = (method, params = {}) => new Promise((ok) => (open.set(++n, ok), child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`)));
  const tool = async (name, args = {}) => {
    const { result } = await say("tools/call", { name, arguments: args });
    const text = result.content[0].text;
    noValues(text);
    return { text, isError: result.isError };
  };
  const asked = async () => {
    for (let i = 0; i < 100; i++) {
      const found = err.match(/http\S+#connect=\S+/);
      if (found) return ((err = ""), found[0]);
      await new Promise((ok) => setTimeout(ok, 100));
    }
    throw new Error("nothing was asked");
  };
  const hello = () => say("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name, version: "1" } });
  return { say, tool, asked, hello, end: () => new Promise((ok) => (child.on("close", ok), child.stdin.end())) };
}
/** What the browser does when the tool opens an address. */
const visit = async (url) => {
  await page.goto("about:blank");
  await page.goto(url);
};

let step = "";
const check = async (name, fn) => {
  step = name;
  await fn();
  console.log("  ok", name);
};

try {
  console.log("agents");
  await check("before it's connected it says what to do", async () => {
    const r = await ks(["list"]);
    assert.equal(r.code, 1);
    assert.match(r.err, /keysquirrel connect/);
    assert.match(await good(["--help"]), /keysquirrel run/);
  });

  await check("connect: the browser opens, and the keys are chosen there", async () => {
    await page.goto(BASE);
    await page.locator(".l-hero").getByRole("button", { name: "用 passkey 创建保险箱" }).click();
    await page.getByText("我已经把它存在安全的地方").click();
    await button("进入保险箱").click();
    await page.locator(".shell").waitFor();
    await add(KEYS.bot, "客服机器人");
    await add(KEYS.claude, "写周报");
    await add(KEYS.github, "自动发布版本");
    await add(KEYS.blog, "博客的自动摘要");
    await synced();

    const { url, end } = await connect();
    await page.goto("about:blank");
    await page.goto(url);
    await page.getByText("终端在等你").waitFor();
    assert.equal(new URL(page.url()).hash, "", "the request doesn't stay in the address");
    await shot("70-asked");
    await open();
    await dialog.getByText("让这台电脑用哪些 key").waitFor();
    assert.equal(await dialog.locator(".picks input:checked").count(), 0, "nothing is chosen for you");
    for (const name of ["博客的自动摘要", "客服机器人", "写周报"]) await dialog.locator(".picks li").filter({ hasText: name }).click();
    await dialog.getByText("变量名都是 OPENAI_API_KEY").waitFor();
    await dialog.getByLabel("这台电脑叫什么").fill("测试电脑");
    await shot("71-pick");
    await button("连接，给它 3 把").click();
    await page.getByText("可以关掉这个页面").waitFor({ timeout: 20_000 });
    await shot("72-connected");
    const r = await end;
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /可以用 3 把 key/);
    noValues(r.out);
  });

  await check("list names them and never shows one", async () => {
    const out = await good(["list"]);
    for (const s of ["博客的自动摘要", "客服机器人", "写周报", "OPENAI_API_KEY", "••••9fKd"]) assert.ok(out.includes(s), s);
    assert.ok(!out.includes("自动发布版本"), "what wasn't chosen isn't there");
    const json = await good(["list", "--json"]);
    noValues(out + json);
    assert.deepEqual(JSON.parse(json).map((k) => [k.purpose, k.variables[0], !!k.needsUse]), [["博客的自动摘要", "OPENAI_API_KEY", false], ["写周报", "ANTHROPIC_API_KEY", false], ["客服机器人", "OPENAI_API_KEY", true]]);
  });

  await check("a program gets them, or only the one it needs", async () => {
    assert.deepEqual(JSON.parse(await good(["run", ...print("OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GITHUB_TOKEN")])), [KEYS.blog, KEYS.claude, ""]);
    assert.deepEqual(JSON.parse(await good(["run", "--use", "客服", ...print("OPENAI_API_KEY", "ANTHROPIC_API_KEY")])), [KEYS.bot, ""]);
    assert.deepEqual(JSON.parse(await good(["run", "--use=zb31", "--use", "anthropic", ...print("OPENAI_API_KEY", "ANTHROPIC_API_KEY")])), [KEYS.bot, KEYS.claude]);
    const many = await ks(["run", "--use", "openai", ...print("OPENAI_API_KEY")]);
    assert.equal(many.code, 1);
    assert.match(many.err, /不止一把/);
    const none = await ks(["run", "--use", "自动发布", ...print("GITHUB_TOKEN")]);
    assert.match(none.err, /没有找到/);
    noValues(many.err + none.err);
    assert.equal((await ks(["run", "--", "node", "-e", "process.exit(7)"])).code, 7);
    assert.equal((await ks(["run", "--", "no-such-program"])).code, 127);
    assert.equal((await ks(["run"])).code, 2);
  });

  await check("an agent's own login isn't switched to a key by surprise", async () => {
    const r = await ks(["run", "--show", "--", "claude"]);
    assert.equal(r.out.trim(), `anthropic= openai=${KEYS.blog}`);
    assert.match(r.err, /没有把 ANTHROPIC_API_KEY 交给 claude/);
    assert.match(await good(["run", "--use", "周报", "--show", "--", "claude"]), new RegExp(`anthropic=${KEYS.claude}`));
  });

  await check("what's kept there is encrypted, and only this account can read it", async () => {
    const kept = readFileSync(FILE, "utf8");
    noValues(kept);
    assert.ok(!kept.includes("博客"));
    assert.equal(statSync(FILE).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(join(FILE, "..")), ["computer.json"]);
  });

  await check("without a network it uses what it has", async () => {
    later();
    const r = await ks(["run", ...print("OPENAI_API_KEY")], OFFLINE);
    assert.deepEqual(JSON.parse(r.out), [KEYS.blog]);
  });

  await check("a key replaced in the vault is replaced there", async () => {
    await page.goto(`${BASE}/app`);
    await open();
    await page.locator(".rows li").filter({ hasText: "博客的自动摘要" }).locator(".row-main").click();
    await button("编辑").click();
    await page.getByLabel("Key", { exact: true }).fill(NEW_BLOG);
    const told = page.waitForResponse((r) => r.url().includes("/api/computers/") && r.request().method() === "PUT");
    await button("保存").click();
    assert.equal((await told).status(), 200);
    later();
    assert.deepEqual(JSON.parse(await good(["run", ...print("OPENAI_API_KEY")])), [NEW_BLOG]);
  });

  await check("Settings shows the computer, and changes what it may use", async () => {
    await nav("设置");
    const row = page.locator(".set-row").filter({ hasText: "测试电脑" });
    await row.getByText("3 把 key · 今天用过").waitFor();
    await row.scrollIntoViewIfNeeded();
    await shot("73-settings");
    await row.getByRole("button", { name: "改选" }).click();
    await dialog.locator(".picks li").filter({ hasText: "写周报" }).click();
    await dialog.locator(".picks li").filter({ hasText: "自动发布版本" }).click();
    await button("保存，给它 3 把").click();
    await page.getByText("改好了").waitFor();
    later();
    const now = JSON.parse(await good(["list", "--json"])).map((k) => k.purpose);
    assert.deepEqual(now.sort(), ["博客的自动摘要", "客服机器人", "自动发布版本"].sort());
  });

  await check("disconnected from Settings: its keys are gone the next time", async () => {
    await synced();
    await page.locator(".set-row").filter({ hasText: "测试电脑" }).getByRole("button", { name: "断开" }).click();
    await dialog.getByRole("button", { name: "断开", exact: true }).click();
    await page.locator(".set-row").filter({ hasText: "测试电脑" }).waitFor({ state: "detached" });
    later();
    const r = await ks(["list"]);
    assert.equal(r.code, 1);
    assert.match(r.err, /已经被断开/);
    assert.ok(!existsSync(FILE));
    await synced();
  });

  await check("connects to the agents here, and leaves by itself", async () => {
    const { url, end } = await connect();
    await page.goto("about:blank");
    await page.goto(url);
    await open();
    await dialog.getByText("全选").click();
    await button("连接，给它 4 把").click();
    await page.getByText("可以关掉这个页面").waitFor({ timeout: 20_000 });
    assert.equal((await end).code, 0);
    const cursor = join(home, ".cursor/mcp.json");
    const codex = join(home, ".codex/config.toml");
    const mine = '{ "mcpServers": { "other": { "url": "https://example.com" } }, "more": 1 }';
    const toml = 'model = "x"\n\n[mcp_servers.other]\ncommand = "a"\nargs = ["[b]"]\n';
    for (const f of [cursor, codex]) mkdirSync(join(f, ".."), { recursive: true });
    writeFileSync(cursor, mine);
    writeFileSync(codex, toml);
    for (let i = 0; i < 2; i++) assert.match(await good(["agents"]), /接好了：Claude Code、Codex、Cursor/);
    const set = JSON.parse(readFileSync(cursor, "utf8"));
    assert.deepEqual([set.more, Object.keys(set.mcpServers), set.mcpServers.keysquirrel.args[1]], [1, ["other", "keysquirrel"], "mcp"]);
    const now = readFileSync(codex, "utf8");
    assert.ok(now.startsWith(toml) && now.split("[mcp_servers.keysquirrel]").length === 2, now);
    assert.match(readFileSync(join(home, "claude-mcp"), "utf8"), /^mcp add --scope user keysquirrel -- \S+ \S+keysquirrel mcp$/m);
    await good(["disconnect"]);
    assert.ok(!existsSync(FILE));
    assert.equal(readFileSync(codex, "utf8"), toml);
    assert.deepEqual(JSON.parse(readFileSync(cursor, "utf8")), JSON.parse(mine));
    await page.goto(`${BASE}/app`);
    await open();
    await nav("设置");
    await page.getByText("在终端里运行这两行").waitFor();
    assert.equal(await page.locator(".set-row.sub").filter({ hasText: "把 key" }).count(), 0);
    await synced();
  });

  await check("connected, but the terminal can't get through: it says so, and has the keys once it can", async () => {
    const { url, end } = await connect(OFFLINE);
    await page.goto("about:blank");
    await page.goto(url);
    await open();
    await dialog.locator(".picks li").filter({ hasText: "客服机器人" }).click();
    await button("连接，给它 1 把").click();
    await page.getByText("可以关掉这个页面").waitFor({ timeout: 20_000 });
    const r = await end;
    assert.equal(r.code, 1);
    assert.match(r.err, /这个终端连不上 KeySquirrel，还没取到 key/);
    assert.ok(!r.out.includes("把 key"), r.out);
    assert.match(await good(["list"]), /客服机器人/);
    await good(["disconnect"]);
    await page.goto(`${BASE}/app`);
    await open();
    await nav("设置");
    await page.getByText("在终端里运行这两行").waitFor();
    await synced();
  });

  await check("an answer meant for someone else is refused", async () => {
    const { url, child, end } = await connect();
    const { port } = JSON.parse(Buffer.from(new URL(url).hash.slice(9), "base64url"));
    for (const answer of ["", "x", Buffer.from(JSON.stringify({ pub: "AAAA", iv: "AAAA", ct: "AAAA" })).toString("base64url")]) assert.equal((await fetch(`http://127.0.0.1:${port}/connected?answer=${answer}`)).status, 400);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 404);
    assert.ok(!existsSync(FILE));
    child.kill();
    await end;
  });

  const a = agent("claude-code");
  const project = join(home, "project");
  await check("an agent that needs a key asks for it: this computer is connected and the key saved on the spot", async () => {
    const { result } = await a.hello();
    assert.equal(result.protocolVersion, "2025-06-18");
    assert.ok(result.instructions.includes("list_keys") && result.instructions.length < 700);
    assert.deepEqual((await a.say("tools/list")).result.tools.map((x) => x.name), ["list_keys", "request_key", "fill_env_file"]);
    assert.match((await a.tool("list_keys")).text, /isn't connected/);

    const answer = a.tool("request_key", { what: "Firecrawl", why: "每天抓一次竞品价格" });
    await visit(await a.asked());
    await page.getByText("Claude Code 在等一把 key：Firecrawl").waitFor();
    await shot("74-agent-locked");
    await open();
    await dialog.getByText("没有找到和“Firecrawl”对得上的 key").waitFor();
    assert.equal(await dialog.getByRole("link", { name: "去 Firecrawl 创建" }).getAttribute("href"), "https://www.firecrawl.dev/app/api-keys");
    await shot("75-agent-none");
    await button("存一把新的").click();
    await page.getByLabel("Key", { exact: true }).fill(SCRAPE);
    assert.equal(await page.getByLabel("平台").inputValue(), "firecrawl");
    await page.getByLabel("它用来做什么").fill("竞品价格");
    await button("保存").click();
    await dialog.getByText("Claude Code 想用一把 key").waitFor();
    assert.equal(await dialog.locator("li").filter({ has: page.locator("input:checked") }).locator("b").textContent(), "竞品价格");
    await shot("76-agent-give");
    await button("给它用").click();
    await page.getByText("可以关掉这个页面").waitFor({ timeout: 20_000 });
    const { text, isError } = await answer;
    assert.ok(!isError && text.startsWith("Allowed") && text.includes("FIRECRAWL_API_KEY") && text.includes("keysquirrel run"), text);
    assert.equal(JSON.parse(await good(["list", "--json"])).length, 1);
  });

  await check("one more key: a touch, and it goes on", async () => {
    assert.match((await a.tool("request_key", { what: "firecrawl", why: "" })).text, /already allowed/);
    const answer = a.tool("request_key", { what: "OPENAI_API_KEY", why: "生成博客摘要" });
    await visit(await a.asked());
    await open();
    await dialog.getByText("生成博客摘要").waitFor();
    await dialog.locator(".picks li").filter({ hasText: "博客的自动摘要" }).click();
    await shot("77-agent-pick");
    await button("给它用").click();
    await page.getByText("给它了").waitFor();
    await shot("78-agent-given");
    const { text } = await answer;
    assert.ok(text.includes("博客的自动摘要") && !text.includes("竞品价格"), text);
    await button("好").click();
    await synced();
  });

  await check("keys go into a project's .env, and not into Git", async () => {
    mkdirSync(project);
    execFileSync("git", ["init", "-q"], { cwd: project });
    const env = join(project, ".env");
    writeFileSync(env, "# settings\nPORT=3000\nOPENAI_KEY=your-key-here\nSTRIPE_SECRET_KEY=the-only-copy-of-something\n");
    const fill = (keys, file = env) => a.tool("fill_env_file", { file, keys });
    const { text, isError } = await fill([{ key: "博客的自动摘要", variable: "OPENAI_KEY" }, { key: "竞品价格" }]);
    assert.ok(!isError && text.includes(".gitignore"), text);
    assert.equal(readFileSync(env, "utf8"), `# settings\nPORT=3000\nOPENAI_KEY=${NEW_BLOG}\nSTRIPE_SECRET_KEY=the-only-copy-of-something\nFIRECRAWL_API_KEY=${SCRAPE}\n`);
    assert.equal(execFileSync("git", ["status", "--porcelain", "-uall"], { cwd: project, encoding: "utf8" }), "?? .gitignore\n");
    for (const [keys, file, why] of [
      [[{ key: "竞品价格", variable: "STRIPE_SECRET_KEY" }], env, /已经有内容/],
      [[{ key: "竞品价格", variable: "PATH" }], env, /不能当变量名/],
      [[{ key: "竞品价格" }], join(project, "README.md"), /不像是放 key 的文件/],
      [[{ key: "竞品价格" }], join(project, ".env.example"), /不像是放 key 的文件/],
      [[{ key: "竞品价格" }], ".env", /absolute/],
      [[{ key: "没有的" }], env, /没有找到/],
    ]) {
      const r = await fill(keys, file);
      assert.ok(r.isError && why.test(r.text), r.text);
    }
    writeFileSync(join(project, ".env.test"), "");
    execFileSync("git", ["add", "-f", ".env.test"], { cwd: project });
    assert.match((await fill([{ key: "竞品价格" }], join(project, ".env.test"))).text, /在 Git 里/);
    assert.match((await fill([{ key: "竞品价格", variable: "VITE_FIRECRAWL_KEY" }], join(project, ".env.local"))).text, /visible to everyone/);
    // The same by hand, in the folder's usual file.
    assert.match(execFileSync(PROGRAM, ["fill", "--use", "竞品"], { cwd: project, env: ENV, encoding: "utf8" }), /\.env\.local：FIRECRAWL_API_KEY/);
  });

  await check("what a program prints reaches an agent without the keys", async () => {
    const all = `process.stdout.write("a=" + process.env.OPENAI_API_KEY.slice(0, 30)); setTimeout(() => process.stdout.write(process.env.OPENAI_API_KEY.slice(30) + "&"), 50); console.error(process.env.FIRECRAWL_API_KEY)`;
    const r = await ks(["run", "--", "node", "-e", all]);
    assert.deepEqual([r.out, r.err], ["a=[OPENAI_API_KEY]&", "[FIRECRAWL_API_KEY]\n"]);
    const shell = await good(["run", "--use", "竞品", "--as", "SCRAPER", "--", "sh", "-c", 'echo "$SCRAPER ${#SCRAPER}"']);
    assert.equal(shell, `[SCRAPER] ${SCRAPE.length}\n`);
  });

  await check("replaced in the vault, replaced in the .env; taken back, gone from it", async () => {
    await page.locator(".rows li").filter({ hasText: "博客的自动摘要" }).locator(".row-main").click();
    await button("编辑").click();
    await page.getByLabel("Key", { exact: true }).fill(KEYS.blog);
    const told = page.waitForResponse((r) => r.url().includes("/api/computers/") && r.request().method() === "PUT");
    await button("保存").click();
    await told;
    later();
    await a.tool("list_keys");
    const env = () => readFileSync(join(project, ".env"), "utf8");
    assert.match(env(), new RegExp(`^OPENAI_KEY=${KEYS.blog}$`, "m"));
    // A line someone has changed is theirs.
    writeFileSync(join(project, ".env"), env().replace(SCRAPE, "changed-by-hand-0123"));
    await synced();
    await nav("设置");
    await page.locator(".set-row.sub").filter({ hasText: "2 把 key" }).getByRole("button", { name: "断开" }).click();
    await dialog.getByRole("button", { name: "断开", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    later();
    assert.match((await a.tool("list_keys")).text, /已经被断开/);
    assert.match(env(), /^OPENAI_KEY=$/m);
    assert.match(env(), /^FIRECRAWL_API_KEY=changed-by-hand-0123$/m);
    assert.ok(!readFileSync(join(project, ".env.local"), "utf8").includes(SCRAPE));
    assert.match((await a.tool("list_keys")).text, /isn't connected/);
    await synced();
  });

  await check("the newest version of the protocol, and its errors", async () => {
    const meta = (v) => ({ _meta: { "io.modelcontextprotocol/protocolVersion": v, "io.modelcontextprotocol/clientInfo": { name: "x" } } });
    const found = (await a.say("server/discover", meta("2026-07-28"))).result;
    assert.ok(found.supportedVersions.includes("2026-07-28") && found.resultType === "complete");
    assert.equal((await a.say("tools/list", meta("1900-01-01"))).error.code, -32022);
    assert.equal((await a.say("resources/list")).error.code, -32601);
    assert.equal((await a.say("tools/call", { name: "nope" })).error.code, -32602);
    assert.equal(await a.end(), 0);
  });

  await check("nothing readable was sent, and no errors", async () => {
    const sent = wire.join("\n");
    assert.ok(sent.length > 2000);
    for (const s of [...Object.values(KEYS).map((k) => k.slice(8)), NEW_BLOG.slice(8), SCRAPE.slice(8), "博客", "Firecrawl", "客服", "测试电脑", "connect="]) assert.ok(!sent.includes(s), `sent: ${s.slice(0, 12)}`);
    assert.deepEqual(errors, []);
  });
  console.log("all passed");
} catch (e) {
  console.error(`\nFAILED ${step}\n`, e, errors);
  await page.screenshot({ path: "/tmp/agents-fail.png" }).catch(() => {});
  process.exitCode = 1;
} finally {
  for (const child of started) child.kill();
  if (!page.url().startsWith(BASE)) await page.goto(BASE).catch(() => {});
  await leaveNothing(page, token);
  await browser.close();
  rmSync(home, { recursive: true, force: true });
}
