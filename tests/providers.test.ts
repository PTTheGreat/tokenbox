import { describe, expect, it } from "vitest";
import { detectKey, getProvider, isKnownSite, parseDotenv, PROVIDERS, providerFromEnvName, providersAt, SITE_MATCHES } from "../src/core/providers";

const r = (n: number, set = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") =>
  Array.from({ length: n }, (_, i) => set[(i * 7 + 3) % set.length]).join("");

describe("detectKey", () => {
  it.each([
    ["sk-ant-api03-" + r(90), "anthropic"],
    ["sk-proj-" + r(120), "openai"],
    ["sk-or-v1-" + r(64, "0123456789abcdef"), "openrouter"],
    ["AIza" + r(35), "google"],
    ["gsk_" + r(52), "groq"],
    ["xai-" + r(80), "xai"],
    ["hf_" + r(34), "huggingface"],
    ["ghp_" + r(36), "github"],
    ["github_pat_" + r(82), "github"],
    ["AKIA" + r(16, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"), "aws"],
    ["sk_live_" + r(40), "stripe"],
    [r(32, "0123456789abcdef") + "." + r(16), "zhipu"],
    ["sk-" + r(32, "0123456789abcdef"), "deepseek"],
    ["fc-" + r(32, "0123456789abcdef"), "firecrawl"],
    ["apify_api_" + r(36), "apify"],
    ["tvly-dev-" + r(32), "tavily"],
    ["jina_" + r(65), "jina"],
    ["cfut_" + r(48), "cloudflare"],
    ["npm_" + r(36), "npm"],
  ])("%s → %s", (key, provider) => {
    expect(detectKey(key).providers[0]).toBe(provider);
  });

  it("returns several candidates for ambiguous sk- keys", () => {
    expect(detectKey("sk-" + r(32, "0123456789abcdef")).providers).toContain("dashscope");
  });

  it("returns nothing for unknown shapes", () => {
    expect(detectKey("hello world").providers).toEqual([]);
  });
});

describe("dotenv", () => {
  it("parses common forms", () => {
    const got = parseDotenv(`# comment\nexport OPENAI_API_KEY="sk-1"\nANTHROPIC_API_KEY=sk-ant-2 # trailing\n\nEMPTY=\nFOO: 'bar'`);
    expect(got).toEqual([
      { name: "OPENAI_API_KEY", value: "sk-1" },
      { name: "ANTHROPIC_API_KEY", value: "sk-ant-2" },
      { name: "FOO", value: "bar" },
    ]);
  });
  it("maps env names to providers", () => {
    expect(providerFromEnvName("CLAUDE_KEY")).toBe("anthropic");
    expect(providerFromEnvName("DASHSCOPE_API_KEY")).toBe("dashscope");
    expect(providerFromEnvName("NEXT_PUBLIC_FIRECRAWL_KEY")).toBe("firecrawl");
    expect(providerFromEnvName("SCRAPER_API_KEY")).toBeUndefined();
  });
});

describe("the list of platforms", () => {
  it("has no repeated ids, and every one recognises its own variable name", () => {
    expect(new Set(PROVIDERS.map((p) => p.id)).size).toBe(PROVIDERS.length);
    for (const p of PROVIDERS) expect(getProvider(providerFromEnvName(p.env)!)?.env).toBe(p.env);
  });

  it("knows which site belongs to whom", () => {
    expect(providersAt("openrouter.ai")).toEqual(["openrouter"]);
    expect(providersAt("us-east-1.console.aws.amazon.com")).toEqual(["aws"]);
    expect(providersAt("console.cloud.tencent.com")).toEqual(["hunyuan", "tencentcloud"]);
    expect(providersAt("notopenrouter.ai")).toEqual([]);
    expect(isKnownSite("vercel.com")).toBe(true);
    expect(isKnownSite("evil-vercel.com")).toBe(false);
  });

  it("asks for named sites over https, never for everything", () => {
    for (const m of SITE_MATCHES) expect(m).toMatch(/^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\/\*$/);
  });
});
