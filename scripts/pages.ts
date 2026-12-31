/**
 * The website's written pages: /privacy, /security and /support. Each holds both languages, so one
 * address suits the app stores, people without JavaScript, and everyone else (public/page.js picks one).
 * The text is Markdown in docs/site, and SECURITY.md for the English half of /security.
 */
import { readFileSync } from "node:fs";
import { marked } from "marked";
import type { Plugin } from "vite";
import { CONTACT, OPERATOR, PRODUCTION_HOST } from "../site.config.ts";
import { GLYPH, GLYPH_BOX, WORDMARK } from "../src/ui/brand.ts";

const LANGS = { zh: "zh-CN", en: "en" } as const;
type Lang = keyof typeof LANGS;
const NAMES: Record<string, Record<Lang, string>> = {
  privacy: { zh: "隐私政策", en: "Privacy" },
  security: { zh: "安全说明", en: "Security" },
  support: { zh: "帮助", en: "Help" },
};
export const PAGES = Object.keys(NAMES);

const root = new URL("..", import.meta.url);
const source = (page: string, lang: Lang) => readFileSync(new URL(page === "security" && lang === "en" ? "SECURITY.md" : `docs/site/${page}.${lang}.md`, root), "utf8");

const FACTS: Record<string, Record<Lang, string>> = {
  host: { zh: PRODUCTION_HOST ?? "localhost:5173", en: PRODUCTION_HOST ?? "localhost:5173" },
  operator: { zh: OPERATOR ? ` ${OPERATOR} ` : "它的开发者", en: OPERATOR ?? "its developer" },
  contact: {
    zh: CONTACT ? `写信到 [${CONTACT}](mailto:${CONTACT})。` : "在 [GitHub](https://github.com/PTTheGreat/tokenbox/issues) 上留言。",
    en: CONTACT ? `Write to [${CONTACT}](mailto:${CONTACT}).` : "Leave a message on [GitHub](https://github.com/PTTheGreat/tokenbox/issues).",
  },
};

function article(page: string, lang: Lang): string {
  const text = source(page, lang).replace(/\{\{(\w+)\}\}/g, (_, k: string) => FACTS[k][lang]);
  const html = (marked.parse(text, { async: false }) as string).replaceAll("<table>", '<div class="wide"><table>').replaceAll("</table>", "</table></div>");
  return `<article lang="${LANGS[lang]}">${html}</article>`;
}

const both = (page: string) => (Object.keys(LANGS) as Lang[]).map((l) => `<span lang="${LANGS[l]}">${NAMES[page][l]}</span>`).join(" ");

export const html = (page: string) => `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#f2f4f0" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#0a1310" media="(prefers-color-scheme: dark)" />
    <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
    <title>${NAMES[page].zh} · ${NAMES[page].en} | KeySquirrel</title>
    <script src="/page.js"></script>
    <link rel="stylesheet" href="/page.css" />
  </head>
  <body>
    <header>
      <a class="home" href="/" aria-label="KeySquirrel">
        <svg class="glyph" height="26" viewBox="${GLYPH_BOX}" aria-hidden="true"><path d="${GLYPH}" fill-rule="evenodd" /></svg>
        <svg height="20" viewBox="0 0 ${WORDMARK.width} ${WORDMARK.height}" aria-hidden="true"><path d="${WORDMARK.d}" fill="currentColor" /></svg>
      </a>
      <button type="button" id="lang" hidden><span lang="zh-CN">English</span><span lang="en">中文</span></button>
    </header>
    <main>
      ${article(page, "zh")}
      ${article(page, "en")}
    </main>
    <footer>${PAGES.map((p) => `<a href="/${p}"${p === page ? ' aria-current="page"' : ""}>${both(p)}</a>`).join("")}</footer>
  </body>
</html>
`;

export function pages(): Plugin {
  return {
    name: "keysquirrel-pages",
    applyToEnvironment: (env) => env.name === "client",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = req.url?.match(/^\/(\w+)(\.html)?(\?|$)/)?.[1];
        if (!page || !PAGES.includes(page)) return next();
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(html(page));
      });
    },
    generateBundle() {
      for (const p of PAGES) this.emitFile({ type: "asset", fileName: `${p}.html`, source: html(p) });
    },
  };
}
