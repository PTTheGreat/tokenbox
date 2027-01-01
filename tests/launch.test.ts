import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { html, PAGES } from "../scripts/pages";
import { EXTENSION_ID } from "../site.config";

describe("what has to be right before launch", () => {
  it("works out the extension's id the way Chrome does", () => {
    expect(EXTENSION_ID).toMatch(/^[a-p]{32}$/);
  });

  it("has privacy, security, help and team pages in both languages, with every blank filled in", () => {
    expect(PAGES).toEqual(["privacy", "security", "support", "team", "security-details"]);
    for (const p of PAGES) {
      const page = html(p);
      expect(page).toContain('<article lang="zh-CN">');
      expect(page).toContain('<article lang="en">');
      expect(page).not.toMatch(/\{\{|undefined|null/);
      // The security headers allow no inline scripts or styles.
      expect(page).not.toMatch(/<script>|style=|onclick/);
      for (const [, path] of page.matchAll(/(?:src|href)="\/([^"?]+)"/g)) expect(PAGES.includes(path) || existsSync(`public/${path}`), path).toBe(true);
    }
  });

  it("lets exactly one iOS app use this site's passkeys", () => {
    const file = JSON.parse(readFileSync("public/.well-known/apple-app-site-association", "utf8"));
    expect(file.webcredentials.apps).toHaveLength(1);
    expect(file.webcredentials.apps[0]).toMatch(/^[A-Z0-9]{10}\.dev\.keysquirrel\.app$/);
  });
});
