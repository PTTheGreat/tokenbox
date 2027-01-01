/**
 * The website's written pages: /privacy, /security, /support and /security-details. Each holds both languages, so one
 * address suits the app stores, people without JavaScript, and everyone else (public/page.js picks one).
 * The text is Markdown in docs/site, and SECURITY.md for the English half of /security-details.
 */
import { readFileSync } from "node:fs";
import { marked } from "marked";
import type { Plugin } from "vite";
import { CONTACT, OPERATOR, OPERATOR_SITE, PRODUCTION_HOST } from "../site.config.ts";
import { GLYPH, GLYPH_BOX, WORDMARK } from "../src/ui/brand.ts";

const LANGS = { zh: "zh-CN", en: "en" } as const;
type Lang = keyof typeof LANGS;
const NAMES: Record<string, Record<Lang, string>> = {
  privacy: { zh: "隐私政策", en: "Privacy" },
  security: { zh: "安全说明", en: "Security" },
  support: { zh: "帮助", en: "Help" },
  "security-details": { zh: "安全说明，技术版", en: "Security in detail" },
};
/** What a search result shows under the name. */
const ABOUT: Record<string, Record<Lang, string>> = {
  privacy: { zh: "KeySquirrel 收集什么、不收集什么，数据存在哪里，怎么删除。", en: "What KeySquirrel collects and doesn't, where it's kept and how to delete it." },
  security: { zh: "用大白话说明 API key 是怎么加密保存的、我们知道什么、有什么防不住。", en: "How your API keys are encrypted, what we know, and what we can't protect you from, in plain words." },
  support: { zh: "换设备、恢复保险箱、插件没有弹出来怎么办，以及怎么联系我们。", en: "Changing devices, recovering a vault, what to do when the extension doesn't pop up, and how to reach us." },
  "security-details": { zh: "KeySquirrel 的加密算法、数据格式、威胁模型和测试。", en: "The algorithms, data format, threat model and tests behind KeySquirrel." },
};
export const PAGES = Object.keys(NAMES);
/** Linked from every page. The detailed one is linked from /security. */
const MAIN = PAGES.filter((p) => p !== "security-details");

const root = new URL("..", import.meta.url);
const source = (page: string, lang: Lang) => readFileSync(new URL(page === "security-details" && lang === "en" ? "SECURITY.md" : `docs/site/${page}.${lang}.md`, root), "utf8");

const FACTS: Record<string, Record<Lang, string>> = {
  host: { zh: PRODUCTION_HOST ?? "localhost:5173", en: PRODUCTION_HOST ?? "localhost:5173" },
  operator: { zh: ` [${OPERATOR}](${OPERATOR_SITE}) `, en: `[${OPERATOR}](${OPERATOR_SITE})` },
  contact: {
    zh: CONTACT ? `写信到 [${CONTACT}](mailto:${CONTACT})。` : "在 [GitHub](https://github.com/PTTheGreat/tokenbox/issues) 上留言。",
    en: CONTACT ? `Write to [${CONTACT}](mailto:${CONTACT}).` : "Leave a message on [GitHub](https://github.com/PTTheGreat/tokenbox/issues).",
  },
};

/** One key on its way from one device to another, as each of them sees it. */
function journey(lang: Lang): string {
  const zh = lang === "zh";
  const name = zh ? "博客的自动摘要" : "Blog summaries";
  const device = (title: string) => `<li><b>${title}</b><p>${name}<code>sk-or-v1-9f3a…c41e</code></p></li>`;
  return `<ol class="journey">
${device(zh ? "你的电脑" : "Your computer")}
<li class="server"><b>${zh ? "服务器" : "The server"}</b><p><code>q7Zk0vXc2mB9tLwE4uRy8NfHs1Jd6oPaT5gWi3KxMbV+CzDnQeUhAr/S</code></p></li>
${device(zh ? "你的手机" : "Your phone")}
</ol>`;
}

function article(page: string, lang: Lang): string {
  const text = source(page, lang).replace(/\{\{(\w+)\}\}/g, (_, k: string) => (k === "journey" ? journey(lang) : FACTS[k][lang]));
  const html = (marked.parse(text, { async: false }) as string).replaceAll("<table>", '<div class="wide"><table>').replaceAll("</table>", "</table></div>");
  return `<article lang="${LANGS[lang]}">${html}</article>`;
}

const both = (page: string) => (Object.keys(LANGS) as Lang[]).map((l) => `<span lang="${LANGS[l]}">${NAMES[page][l]}</span>`).join(" ");

const shell = (page: string, title: string, head: string, main: string) => `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#f2f4f0" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#0a1310" media="(prefers-color-scheme: dark)" />
    <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
    ${head}
    <title>${title} | KeySquirrel</title>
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
      ${main}
    </main>
    <footer>${MAIN.map((p) => `<a href="/${p}"${p === page ? ' aria-current="page"' : ""}>${both(p)}</a>`).join("")}</footer>
  </body>
</html>
`;

export function html(page: string): string {
  const title = `${NAMES[page].zh} · ${NAMES[page].en}`;
  const about = `${ABOUT[page].zh} ${ABOUT[page].en}`;
  const url = `https://${PRODUCTION_HOST ?? "localhost"}`;
  const head = [
    `<meta name="description" content="${about}" />`,
    `<link rel="canonical" href="${url}/${page}" />`,
    `<meta property="og:title" content="${title} | KeySquirrel" />`,
    `<meta property="og:description" content="${about}" />`,
    `<meta property="og:url" content="${url}/${page}" />`,
    `<meta property="og:image" content="${url}/og.png" />`,
  ];
  return shell(page, title, head.join("\n    "), `${article(page, "zh")}\n      ${article(page, "en")}`);
}

/** For an address that doesn't exist. */
const missing = () =>
  shell(
    "404",
    "没有这个页面 · Page not found",
    '<meta name="robots" content="noindex" />',
    `<article lang="zh-CN"><h1>没有这个页面</h1><p>网址可能写错了，或者页面已经搬走。<a href="/">去首页</a>，或者<a href="/app">打开你的保险箱</a>。</p></article>
      <article lang="en"><h1>Page not found</h1><p>The address may be mistyped, or the page has moved. <a href="/">Go to the front page</a> or <a href="/app">open your vault</a>.</p></article>`,
  );

export function pages(): Plugin {
  return {
    name: "keysquirrel-pages",
    applyToEnvironment: (env) => env.name === "client",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = req.url?.match(/^\/([\w-]+)(\.html)?(\?|$)/)?.[1];
        if (!page || !PAGES.includes(page)) return next();
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(html(page));
      });
    },
    generateBundle() {
      for (const p of PAGES) this.emitFile({ type: "asset", fileName: `${p}.html`, source: html(p) });
      this.emitFile({ type: "asset", fileName: "404.html", source: missing() });
    },
  };
}
