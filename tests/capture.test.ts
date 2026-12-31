import { describe, expect, it } from "vitest";
import { belongTogether, classifyField, findKeys, itemFrom, join, looksGenerated, siteName, wantedProvider, type Capture, type Near } from "../src/core/capture";

const hex = (n: number) => "9f3a17c04be28d56".repeat(8).slice(0, n);
const mixed = (n: number) => "Rk9vTm2xLb7QwZ4sYpC8nHd3JfGe6KuA1oXi5MtEr0Vq".repeat(3).slice(0, n);
const near = (host: string, label = "", around = ""): Near => ({ host, label, around });

describe("findKeys", () => {
  it("takes known formats wherever they're copied", () => {
    expect(findKeys(`  sk-or-v1-${hex(64)}\n`, near("openrouter.ai"))).toEqual([{ secret: `sk-or-v1-${hex(64)}`, provider: "openrouter", env: "", sure: true }]);
    expect(findKeys(`fc-${hex(32)}`, near("docs.google.com"))[0].provider).toBe("firecrawl");
  });

  it("uses the site to choose between platforms that share a format", () => {
    const key = `sk-${hex(32)}`;
    expect(findKeys(key, near("platform.deepseek.com"))[0].provider).toBe("deepseek");
    expect(findKeys(key, near("bailian.console.aliyun.com"))[0].provider).toBe("dashscope");
  });

  it("takes an unknown format only where the page calls it a key", () => {
    const key = mixed(40);
    expect(findKeys(key, near("console.openhub.example", "Your new API key"))).toHaveLength(1);
    expect(findKeys(key, near("console.openhub.example", "", "API Keys | OpenHub /settings/keys"))).toHaveLength(1);
    expect(findKeys(key, near("console.openhub.example", "复制密钥"))).toHaveLength(1);
    expect(findKeys(key, near("example.com", "Build number", "Releases"))).toHaveLength(0);
    expect(findKeys(key, near("serpapi.com", "", "Your Private API Key"))[0].provider).toBe("serpapi");
  });

  it("leaves ids alone, even on a page about keys", () => {
    const uuid = "3f2a9b1c-7d4e-4f60-8a21-5c9e0b7d1f38";
    expect(findKeys(uuid, near("app.example.com", "Project ID", "API keys"))).toHaveLength(0);
    expect(findKeys(uuid, near("app.example.com", "", "API keys"))).toHaveLength(0);
    expect(findKeys(uuid, near("app.example.com", "API key", ""))).toHaveLength(1);
    expect(findKeys(mixed(28), near("app.example.com", "Organization ID", "API keys"))).toHaveLength(0);
  });

  it.each([
    "npm install @openrouter/ai-sdk-provider",
    "https://openrouter.ai/settings/keys?tab=api-keys-2024abcdef",
    "authentication-service-v2-production",
    "my-project-2024-eu-west-1",
    "someone.long.address@example.com",
    "1234567890123456789012",
    "PriceCheckerBackgroundWorker",
    "公司的客服机器人用的那把 key",
  ])("ignores ordinary text: %s", (text) => {
    expect(findKeys(text, near("openrouter.ai", "API key", "API keys"))).toHaveLength(0);
  });

  it("reads NAME=value, whole .env snippets and bearer headers", () => {
    expect(findKeys(`export OPENAI_API_KEY="sk-proj-${mixed(60)}"`, near("x.com"))).toMatchObject([{ provider: "openai", env: "OPENAI_API_KEY" }]);
    const got = findKeys(`NEXT_PUBLIC_SUPABASE_URL=https://abc.supabase.co\nSUPABASE_SECRET_KEY=sb_secret_${mixed(30)}\nSCRAPER_API_KEY=${mixed(32)}\nNODE_ENV=production`, near("supabase.com"));
    expect(got.map((k) => [k.env, k.provider])).toEqual([["SUPABASE_SECRET_KEY", "supabase"], ["SCRAPER_API_KEY", ""]]);
    expect(findKeys(`Authorization: Bearer jina_${mixed(60)}`, near("jina.ai"))[0].secret).toBe(`jina_${mixed(60)}`);
  });

  it("takes key files whole", () => {
    const pem = `-----BEGIN PRIVATE KEY-----\n${mixed(64)}\n-----END PRIVATE KEY-----`;
    expect(findKeys(pem, near("x.com"))[0].secret).toBe(pem);
    expect(findKeys(JSON.stringify({ type: "service_account", private_key: pem }), near("x.com"))[0].provider).toBe("google");
  });
});

describe("credentials in two parts", () => {
  const cap = (secret: string, more: Partial<Capture> = {}): Capture => ({ secret, provider: "aws", service: "", env: "", label: "", name: "", url: "https://console.aws.amazon.com/iam", sure: true, parts: [], ...more });
  const id = cap("AKIAIOSFODNN7EXAMPLE", { label: "Access key" });
  const secret = cap(mixed(40), { label: "Secret access key", sure: false });

  it("puts the secret first and the id beside it, in either order", () => {
    for (const pair of [[id, secret], [secret, id]] as const) {
      expect(belongTogether(...pair)).toBe(true);
      expect(join(...pair)).toMatchObject({ secret: secret.secret, parts: [{ label: "Access key", value: id.secret }] });
    }
  });

  it("keeps two whole keys apart", () => {
    const at = { provider: "openrouter", url: "https://openrouter.ai/keys" };
    expect(belongTogether(cap(`sk-or-v1-${hex(64)}`, at), cap(`sk-or-v1-${"1" + hex(63)}`, at))).toBe(false);
    expect(belongTogether(secret, cap(mixed(41), { sure: false, url: "https://other.example/" }))).toBe(false);
  });
});

describe("itemFrom", () => {
  const c: Capture = { secret: "s", provider: "", service: "OpenHub", env: "", label: "", name: "爬虫", url: "https://openhub.example/keys", sure: false, parts: [] };
  it("uses your words, then the page's name for the key, then the platform's", () => {
    expect(itemFrom(c, " 每日抓取 ", ["工作"])).toMatchObject({ title: "每日抓取", service: "OpenHub", tags: ["工作"], url: c.url });
    expect(itemFrom(c, "", []).title).toBe("爬虫");
    expect(itemFrom({ ...c, name: "" }, "", []).title).toBe("OpenHub");
    expect(itemFrom({ ...c, name: "", provider: "openai", env: "OPENAI_API_KEY" }, "", [])).toMatchObject({ title: "OpenAI", service: "", env: "" });
    expect(itemFrom({ ...c, provider: "openai", env: "BLOG_KEY" }, "", []).env).toBe("BLOG_KEY");
  });
});

describe("siteName", () => {
  it.each([
    ["console.openhub.com", { title: "API Keys | OpenHub" }, "OpenHub"],
    ["www.scrapingbee.com", { title: "Dashboard - ScrapingBee" }, "ScrapingBee"],
    ["app.zyte.com", { title: "Home" }, "Zyte"],
    ["dashboard.oxylabs.io", { title: "Users", name: "Oxylabs Dashboard" }, "Oxylabs Dashboard"],
    ["console.example.co.uk", { title: "" }, "Example"],
    ["cn.bing.com", { title: "必应" }, "Bing"],
  ])("%s", (host, page, name) => expect(siteName(host, page)).toBe(name));
});

describe("form fields", () => {
  // The first four are copied from the real pages.
  it.each([
    ["Vercel, key", { label: "Key", attrs: "environment variable key CLIENT_KEY… env-variables/add-form/name-input" }, "variable"],
    ["Vercel, value", { label: "Value", attrs: "secret value Enter a value env-variables/add-form/value-input" }, "value"],
    ["Vercel, note", { label: "Note (Optional)", attrs: "shared environment variable comment Where to rotate, or who to contact" }, "name"],
    ["OpenRouter, key's name", { label: "名称 *", attrs: "name name 例如“聊天机器人密钥”" }, "name"],
    ["OpenRouter, search", { label: "", attrs: "按名称搜索或粘贴密钥…" }, null],
    ["GitHub secret name", { label: "Name *", attrs: "secret_name secret_name YOUR_SECRET_NAME" }, "variable"],
    ["GitHub secret", { label: "Secret *", attrs: "secret_value encrypted_value" }, "value"],
    ["a key's name, in English", { label: "Key name", attrs: "" }, "variable"],
    ["a model provider form", { label: "API Key", attrs: "请输入你的 API Key" }, "secret"],
    ["snake case only", { label: "", attrs: "openai_api_key" }, "secret"],
    ["access token", { label: "Access token", attrs: "" }, "secret"],
    ["a password", { label: "Password", attrs: "password current-password" }, null],
    ["a one-time code", { label: "One-time token", attrs: "otp" }, null],
    ["an email", { label: "Email", attrs: "email" }, null],
    ["a chat box", { label: "", attrs: "Ask anything" }, null],
  ])("%s", (_, field, kind) => expect(classifyField(field)).toBe(kind));

  it("knows whose key is wanted", () => {
    expect(wantedProvider("OPENROUTER_API_KEY")).toBe("openrouter");
    expect(wantedProvider("OpenAI API Key")).toBe("openai");
    expect(wantedProvider("API key for Firecrawl")).toBe("firecrawl");
    expect(wantedProvider("API Key")).toBe("");
  });
});

describe("looksGenerated", () => {
  it("wants a long run of mixed letters and digits", () => {
    expect(looksGenerated(hex(32))).toBe(true);
    expect(looksGenerated("aaaaaaaaaaaaaaaaaaaaaaaa1")).toBe(false);
    expect(looksGenerated("release-2024-11-05-final")).toBe(false);
  });
});
