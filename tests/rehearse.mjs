/**
 * The production build on its production address, without deploying anything: npm run rehearse
 * Or only some of it: npm run rehearse e2e-agents.mjs
 * A copy of the project is built for the real domain and served from this computer over HTTPS. Chrome
 * is told that the domain lives here, and the end-to-end suites run against it. Passkeys, the
 * security headers and the extension's one permission all depend on the domain, so this is where a
 * mistake in them would show.
 */
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash, X509Certificate } from "node:crypto";
import { createServer as createProxy, request } from "node:http";
import { createServer } from "node:https";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const here = resolve(import.meta.dirname, "..");
const copy = mkdtempSync(join(tmpdir(), "keysquirrel-rehearsal-"));
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: here, encoding: "utf8" }).trim().split("\n");
for (const f of files) cpSync(join(here, f), join(copy, f), { recursive: true, force: true });
symlinkSync(join(here, "node_modules"), join(copy, "node_modules"));

const config = readFileSync(join(copy, "site.config.ts"), "utf8");
// The copy works with the database on this computer, not the real one.
const cloudflare = readFileSync(join(copy, "cloudflare.config.ts"), "utf8");
writeFileSync(join(copy, "cloudflare.config.ts"), cloudflare.replace("host ? PRODUCTION_DATABASE_ID : LOCAL_DATABASE_ID", "LOCAL_DATABASE_ID"));
const host = config.match(/PRODUCTION_HOST: string \| null = "([^"]+)"/)[1];
// Vite's preview turns away names it doesn't know.
const vite = readFileSync(join(copy, "vite.config.ts"), "utf8");
writeFileSync(join(copy, "vite.config.ts"), vite.replace("preview: {", `preview: { allowedHosts: ["${host}"],`));
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: copy, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, ...env } });

console.log(`building for ${host}`);
run("npm", ["run", "db:local"]);
run("npx", ["vite", "build"]);
run("npm", ["run", "pack"]);
run("npx", ["vite", "build", "-c", "vite.extension.config.ts"]);

const PORT = 5183;
const site = spawn("npx", ["vite", "preview", "--port", String(PORT)], { cwd: copy, stdio: "ignore", detached: true });
run("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "tls.key", "-out", "tls.crt", "-days", "1", "-subj", `/CN=${host}`, "-addext", `subjectAltName=DNS:${host}`]);
const cert = readFileSync(join(copy, "tls.crt"));
const spki = createHash("sha256").update(new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" })).digest("base64");
const tls = createServer({ cert, key: readFileSync(join(copy, "tls.key")) }, (req, res) => {
  const on = request({ host: "localhost", port: PORT, path: req.url, method: req.method, headers: req.headers }, (r) => (res.writeHead(r.statusCode, r.headers), r.pipe(res)));
  on.on("error", () => (res.writeHead(502), res.end()));
  req.pipe(on);
}).listen(0);
// The terminal tool, and npm installing it, go through a proxy that leads here.
const proxy = createProxy().listen(0);
proxy.on("connect", (_req, from) => {
  const to = connect(tls.address().port, "localhost", () => (from.write("HTTP/1.1 200 OK\r\n\r\n"), to.pipe(from).pipe(to)));
  for (const s of [from, to]) s.on("error", () => (from.destroy(), to.destroy()));
});

try {
  for (let i = 0; i < 60; i++) {
    if (site.exitCode !== null) throw new Error(`The site didn't start. Is something else using port ${PORT}?`);
    if (await fetch(`http://localhost:${PORT}/`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const through = `http://localhost:${proxy.address().port}`;
  const env = {
    ...process.env,
    HTTPS_PROXY: through,
    https_proxy: through,
    NO_PROXY: "",
    no_proxy: "",
    NODE_EXTRA_CA_CERTS: join(copy, "tls.crt"),
    npm_config_https_proxy: through,
    npm_config_noproxy: "",
    npm_config_cafile: join(copy, "tls.crt"),
    BASE: `https://${host}`,
    CHROME_ARGS: ["--no-proxy-server", `--host-resolver-rules=MAP ${host}:443 localhost:${tls.address().port}, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1`, `--ignore-certificate-errors-spki-list=${spki}`].join("|"),
  };
  const suites = process.argv.slice(2);
  for (const t of suites.length ? suites : ["e2e.mjs", "e2e-agents.mjs", "e2e-extension.mjs"]) {
    const code = await new Promise((done) => spawn("node", [join("tests", t)], { cwd: copy, stdio: "inherit", env }).on("exit", done));
    if (code) throw new Error(`${t} failed. The copy is in ${copy}`);
  }
  console.log(`\nready for ${host}`);
} finally {
  tls.close();
  proxy.close();
  if (site.exitCode === null) process.kill(-site.pid);
}
