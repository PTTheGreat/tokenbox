import { describe, expect, it } from "vitest";
import { detectKey, fingerprint, parseDotenv, providerFromEnvName } from "../src/core/providers";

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

describe("fingerprint", () => {
  it("shows the prefix and the last four characters", () => {
    expect(fingerprint("sk-ant-api03-" + r(90) + "x7Qa")).toBe("sk-ant-api03-…x7Qa");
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
  });
});
