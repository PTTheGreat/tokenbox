/**
 * The production build on its production address, without deploying anything: npm run rehearse
 * A copy of the project is built for the real domain and served from this computer over HTTPS. Chrome
 * is told that the domain lives here, and both end-to-end suites run against it. Passkeys, the
 * security headers and the extension's one permission all depend on the domain, so this is where a
 * mistake in them would show.
 */
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash, X509Certificate } from "node:crypto";
import { request } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const here = resolve(import.meta.dirname, "..");
const copy = mkdtempSync(join(tmpdir(), "keysquirrel-rehearsal-"));
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: here, encoding: "utf8" }).trim().split("\n");
for (const f of files) cpSync(join(here, f), join(copy, f), { recursive: true, force: true });
symlinkSync(join(here, "node_modules"), join(copy, "node_modules"));

let config = readFileSync(join(copy, "site.config.ts"), "utf8");
config = config.replace("OPERATOR: string | null = null", 'OPERATOR: string | null = "KeySquirrel"');
writeFileSync(join(copy, "site.config.ts"), config);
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

try {
  for (let i = 0; i < 60; i++) {
    if (site.exitCode !== null) throw new Error(`The site didn't start. Is something else using port ${PORT}?`);
    if (await fetch(`http://localhost:${PORT}/`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const env = {
    ...process.env,
    BASE: `https://${host}`,
    CHROME_ARGS: ["--no-proxy-server", `--host-resolver-rules=MAP ${host}:443 localhost:${tls.address().port}, MAP * ~NOTFOUND, EXCLUDE localhost`, `--ignore-certificate-errors-spki-list=${spki}`].join("|"),
  };
  for (const t of ["e2e.mjs", "e2e-extension.mjs"]) {
    const code = await new Promise((done) => spawn("node", [join("tests", t)], { cwd: copy, stdio: "inherit", env }).on("exit", done));
    if (code) throw new Error(`${t} failed. The copy is in ${copy}`);
  }
  console.log(`\nready for ${host}`);
} finally {
  tls.close();
  if (site.exitCode === null) process.kill(-site.pid);
}
