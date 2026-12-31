/** Makes the zip that is uploaded to the Chrome Web Store: npm run pack. Uploading it is a separate, deliberate step. */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { CONTACT, OPERATOR, PRODUCTION_HOST } from "../site.config.ts";

if (!PRODUCTION_HOST || !OPERATOR) throw new Error("Set PRODUCTION_HOST and OPERATOR in site.config.ts first. See docs/launch.md.");
const run = (cmd, args, options = {}) => execFileSync(cmd, args, { stdio: "inherit", ...options });
run("npx", ["vite", "build", "-c", "vite.extension.config.ts"], { env: { ...process.env, STORE: "1" } });
const { version, key, host_permissions } = JSON.parse(readFileSync("dist-extension/manifest.json", "utf8"));
if (key || host_permissions.some((h) => h.includes("localhost"))) throw new Error("This isn't a build for the store.");
for (const locale of ["en", "zh_CN"]) {
  const { name, summary } = JSON.parse(readFileSync(`dist-extension/_locales/${locale}/messages.json`, "utf8"));
  if (name.message.length > 75 || summary.message.length > 132) throw new Error(`The store cuts the ${locale} name or summary short.`);
}
const zip = `release/keysquirrel-${version}.zip`;
mkdirSync("release", { recursive: true });
rmSync(zip, { force: true });
run("zip", ["-qr", `../${zip}`, "."], { cwd: "dist-extension" });
console.log(`\n${zip} is ready for ${PRODUCTION_HOST} (${CONTACT}).`);
