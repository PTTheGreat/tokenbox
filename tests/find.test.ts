import { describe, expect, it } from "vitest";
import { byRecent, forField, isFrom, matches } from "../src/core/find";
import { blankItem } from "../src/core/items";

const at = (n: number) => new Date(n).toISOString();
const items = [
  blankItem({ id: "router", provider: "openrouter", title: "客服机器人", tags: ["工作"], secret: "sk-or-v1-abcc41e", updatedAt: at(3000) }),
  blankItem({ id: "crawl", provider: "firecrawl", title: "每日抓取", tags: ["个人"], secret: "fc-000019fd", updatedAt: at(2000) }),
  blankItem({ id: "hub", service: "OpenHub", title: "团队网关", secret: "zzz8Kq2", url: "https://console.openhub.example/keys", updatedAt: at(1000) }),
];
const ids = (list: typeof items) => list.map((i) => i.id);

describe("finding a key", () => {
  it.each([
    ["客服", ["router"]],
    ["工作", ["router"]],
    ["firecrawl", ["crawl"]],
    ["openhub", ["hub"]],
    ["8kq2", ["hub"]],
    ["sk-or", ["router"]],
    ["openrouter_api_key", ["router"]],
    ["个人 抓取", ["crawl"]],
    ["抓取 工作", []],
  ])("%s", (q, found) => expect(ids(items.filter((i) => matches(i, q)))).toEqual(found));

  it("never matches the middle of a secret", () => {
    expect(matches(items[0], "v1-ab")).toBe(false);
  });

  it("knows the keys of the site you're on, listed or not", () => {
    expect(ids(items.filter((i) => isFrom(i, "openrouter.ai")))).toEqual(["router"]);
    expect(ids(items.filter((i) => isFrom(i, "console.openhub.example")))).toEqual(["hub"]);
    expect(items.some((i) => isFrom(i, ""))).toBe(false);
  });

  it("puts what you used last first", () => {
    expect(ids(byRecent(items, {}))).toEqual(["router", "crawl", "hub"]);
    expect(ids(byRecent(items, { hub: 9000 }))).toEqual(["hub", "router", "crawl"]);
  });

  it("answers a form field with the key it asks for", () => {
    expect(ids(forField(items, { variable: "FIRECRAWL_API_KEY", label: "Value" }, {}))[0]).toBe("crawl");
    expect(ids(forField(items, { variable: "openhub_api_key", label: "" }, {}))[0]).toBe("hub");
    expect(ids(forField(items, { variable: "", label: "Firecrawl API Key" }, {}))[0]).toBe("crawl");
    expect(ids(forField(items, { variable: "", label: "Value" }, { hub: 9000 }))[0]).toBe("hub");
  });
});
