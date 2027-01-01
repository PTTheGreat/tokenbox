/** What the website's build adds to the app itself: a landing page that shows before any script has run, and the extension to try out. */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { build, createServer, type Plugin } from "vite";
import { OPERATOR, OPERATOR_SITE, PRODUCTION_HOST } from "../site.config.ts";
import { PAGES } from "./pages.ts";

const root = join(import.meta.dirname, "..");
const client = (env: { name: string }) => env.name === "client";

const site = `https://${PRODUCTION_HOST ?? "localhost"}`;
const REPO = "https://github.com/PTTheGreat/tokenbox";
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
type Lang = "zh" | "en";

/** The same page three times: "/" suits whoever opens it, and the other two are always in one language, so each can be found in it. */
const FRONTS = [
  { path: "/", file: "index.html", tag: "x-default", first: "zh", langs: ["zh", "en"] },
  { path: "/zh", file: "zh.html", tag: "zh-CN", first: "zh", langs: ["zh"] },
  { path: "/en", file: "en.html", tag: "en", first: "en", langs: ["en"] },
] as const;
const alternates = FRONTS.map((f) => `<link rel="alternate" hreflang="${f.tag}" href="${site}${f.path}" />`);

const FEATURES: Record<Lang, string[]> = {
  zh: ["端到端加密，服务器只有密文", "复制新的 API key 时自动询问要不要保存", "在网页上点一下填入 key", "用 passkey 打开，没有主密码", "多设备同步，断网也能用"],
  en: ["End-to-end encrypted: the server only holds ciphertext", "Offers to save each new API key when you copy it", "Fills a key into a web page with one click", "Opens with a passkey, with no master password", "Syncs between devices and works offline"],
};

/** What search engines and shared links read. */
function head(front: (typeof FRONTS)[number], { title, text }: { title: string; text: string }): string {
  const url = site + front.path;
  const app = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "KeySquirrel",
    url,
    description: text,
    image: `${site}/og.png`,
    applicationCategory: "SecurityApplication",
    operatingSystem: "Web, Chrome",
    softwareVersion: version,
    inLanguage: ["zh-CN", "en"],
    featureList: FEATURES[front.first],
    downloadUrl: `${site}/download/keysquirrel-extension.zip`,
    sameAs: REPO,
    publisher: { "@type": "Organization", name: OPERATOR, url: OPERATOR_SITE },
  };
  return [
    `<meta name="description" content="${text}" />`,
    `<link rel="canonical" href="${url}" />`,
    ...alternates,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="KeySquirrel" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${text}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${site}/og.png" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<script type="application/ld+json">${JSON.stringify(app).replaceAll("<", "\\u003c")}</script>`,
    `<title>${title}</title>`,
  ].join("\n    ");
}

/**
 * The front page as plain HTML, so it's readable on a slow network, and to search engines, long before
 * the app has loaded. "/app" is the app alone: nobody should see the front page flash by on the way to their vault.
 */
export function landing(): Plugin {
  return {
    name: "keysquirrel-landing",
    apply: "build",
    applyToEnvironment: client,
    enforce: "post",
    async generateBundle(_, bundle) {
      const page = bundle["index.html"];
      if (page?.type !== "asset") throw new Error("No index.html in this build");
      const empty = String(page.source);
      const names = new Map(Object.values(bundle).flatMap((f) => (f.type === "asset" ? f.originalFileNames.map((from) => [from, f.fileName] as const) : [])));
      const server = await createServer({ root, configFile: false, plugins: [react()], server: { middlewareMode: true, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true }, build: { assetsInlineLimit: 0 } });
      try {
        const { about, still } = (await server.ssrLoadModule("/src/web/still.tsx")) as typeof import("../src/web/still.tsx");
        for (const front of FRONTS) {
          const text = front.langs.map(still).join("").replaceAll("{{site}}", site).replace(/\/(src\/ui\/logos\/[\w-]+\.svg)/g, (_all, from: string) => {
            const built = names.get(from);
            if (!built) throw new Error(`${from} isn't in this build`);
            return `/${built}`;
          });
          const source = empty
            .replace('<html lang="zh-CN">', `<html lang="${front.first === "zh" ? "zh-CN" : "en"}">`)
            .replace("<title>KeySquirrel</title>", () => head(front, about(front.first)))
            .replace('<div id="root"></div>', () => `<div id="root"></div>\n    <div id="still">${text}</div>`);
          if (front.file === "index.html") page.source = source;
          else this.emitFile({ type: "asset", fileName: front.file, source });
        }
        this.emitFile({ type: "asset", fileName: "app.html", source: empty.replace("<title>", '<meta name="robots" content="noindex" />\n    <title>') });
      } finally {
        await server.close();
      }
    },
  };
}

/** For search engines, and for assistants that read llms.txt. */
export function found(): Plugin {
  const file = (fileName: string, source: string) => ({ type: "asset" as const, fileName, source });
  const url = (path: string, more: string[] = []) => `  <url><loc>${site}${path}</loc>${more.map((m) => m.replace("<link", "<xhtml:link")).join("")}</url>`;
  return {
    name: "keysquirrel-found",
    applyToEnvironment: client,
    generateBundle() {
      this.emitFile(file("robots.txt", `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${site}/sitemap.xml\n`));
      this.emitFile(
        file(
          "sitemap.xml",
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${[...FRONTS.map((f) => url(f.path, alternates)), ...PAGES.map((p) => url(`/${p}`))].join("\n")}\n</urlset>\n`,
        ),
      );
      this.emitFile(file("llms.txt", readFileSync(join(root, "docs/site/llms.txt"), "utf8").replaceAll("{{site}}", site)));
    },
  };
}

/** The extension as a folder to load by hand, for as long as it isn't in the Chrome Web Store. Always the same version as the site. */
export function trial(mode: string): Plugin {
  return {
    name: "keysquirrel-trial",
    apply: "build",
    applyToEnvironment: client,
    async generateBundle() {
      const dir = mkdtempSync(join(tmpdir(), "keysquirrel-trial-"));
      await build({ root, configFile: join(root, "vite.extension.config.ts"), mode, logLevel: "warn", build: { outDir: join(dir, "KeySquirrel"), emptyOutDir: true } });
      execFileSync("zip", ["-qrX", "trial.zip", "KeySquirrel"], { cwd: dir });
      this.emitFile({ type: "asset", fileName: "download/keysquirrel-extension.zip", source: readFileSync(join(dir, "trial.zip")) });
      rmSync(dir, { recursive: true });
    },
  };
}

/** The terminal tool, as a package npm installs straight from the site. It talks to the site it came from. */
export function terminal(mode: string): Plugin {
  return {
    name: "keysquirrel-terminal",
    apply: "build",
    applyToEnvironment: client,
    async generateBundle() {
      const dir = mkdtempSync(join(tmpdir(), "keysquirrel-terminal-"));
      await build({
        root,
        configFile: false,
        publicDir: false,
        logLevel: "warn",
        define: { __SITE__: JSON.stringify(mode === "preview" ? "http://localhost:5173" : site), __VERSION__: JSON.stringify(version) },
        ssr: { noExternal: true },
        build: { ssr: "src/cli/main.ts", target: "node20", outDir: dir, minify: false, rollupOptions: { output: { entryFileNames: "keysquirrel.js", banner: "#!/usr/bin/env node", codeSplitting: false } } },
      });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "keysquirrel", version, description: "Lets programs and agents in your terminal use the API keys you saved in KeySquirrel.", type: "module", bin: { keysquirrel: "keysquirrel.js" }, engines: { node: ">=20" }, homepage: site, repository: { type: "git", url: `git+${REPO}.git` }, license: "MIT" }, null, 2));
      copyFileSync(join(root, "LICENSE"), join(dir, "LICENSE"));
      execFileSync("npm", ["pack", "--silent", "--pack-destination", dir], { cwd: dir });
      this.emitFile({ type: "asset", fileName: "download/keysquirrel.tgz", source: readFileSync(join(dir, `keysquirrel-${version}.tgz`)) });
      rmSync(dir, { recursive: true });
    },
  };
}
