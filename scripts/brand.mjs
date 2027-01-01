/**
 * Exports the brand as files: the icons in public/icons, the picture for shared links, and with a folder argument the full kit
 * for other apps and stores.
 *
 *   node scripts/brand.mjs [folder]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { ASLEEP, COLORS, GLYPH, GLYPH_BOX, SITTING, WORDMARK } from "../src/ui/brand.ts";

const svg = (box, body, extra = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"${extra}>${body}</svg>\n`;
const glyph = (fill) => `<path fill="${fill}" fill-rule="evenodd" d="${GLYPH}"/>`;
const draw = ({ box, shapes }, under = "#fff", skip = "") =>
  svg(
    box,
    shapes
      .filter((s) => s.part !== skip)
      .map((s) => `<path d="${s.d}" fill="${s.fill ?? "none"}"${s.stroke ? ` stroke="${s.stroke === "under" ? under : s.stroke}" stroke-width="${s.width}" stroke-linecap="round"` : ""}${s.transform ? ` transform="${s.transform}"` : ""}/>`)
      .join(""),
  );

/** The glyph on a 1024 square, `share` of its width wide, lifted a little because its weight is low. */
const placed = (fill, share) => {
  const k = (1024 * share) / 826;
  return `<g transform="translate(512 ${512 - 6 * k}) scale(${k}) translate(-563 -497)">${glyph(fill)}</g>`;
};
const ground = (id, top, bottom, rx = 0) => `<defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="1024" height="1024" rx="${rx}" fill="url(#${id})"/>`;
const FOREST = ["#1a4c3e", "#0c2a22"];

const icon = (share, rx) => svg("0 0 1024 1024", ground("g", ...FOREST, rx) + placed(COLORS.squirrel, share));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
async function png(file, source, width, height = width) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${width}px;height:${height}px}</style>${source}`);
  await page.screenshot({ path: file, omitBackground: true });
  await page.close();
}

const icons = new URL("../public/icons/", import.meta.url).pathname;
writeFileSync(`${icons}icon.svg`, icon(0.74, 230));
// The smaller it's shown, the more of the square the squirrel needs.
for (const [size, share] of [[16, 0.86], [32, 0.8], [48, 0.76], [192, 0.72], [512, 0.72]]) await png(`${icons}icon-${size}.png`, icon(share, 230), size);
// The Chrome Web Store wants the picture 96 pixels wide in a square of 128, with nothing around it.
await png(`${icons}icon-128.png`, icon(0.72, 230).replace('viewBox="0 0 1024 1024"', 'viewBox="-171 -171 1366 1366"'), 128);
for (const size of [16, 32]) await png(`${icons}toolbar-${size}.png`, svg("0 0 1024 1024", placed(COLORS.squirrel, 1)), size);
// iOS and Android cut their own corners.
await png(`${icons}icon-180.png`, icon(0.68, 0), 180);
await png(`${icons}icon-maskable-512.png`, icon(0.56, 0), 512);

// What a chat shows when someone shares the address.
const inside = (source, x, y, width, height) => source.replace("<svg ", `<svg x="${x}" y="${y}" width="${width}" height="${height}" `);
const words = svg(`0 0 ${WORDMARK.width} ${WORDMARK.height}`, `<path fill="#fff" d="${WORDMARK.d}"/>`);
const card = `<rect width="1200" height="630" fill="${COLORS.forest}"/>${inside(draw(SITTING, COLORS.forest), 118, 135, 410, 361)}${inside(words, 604, 272, 478, (478 * WORDMARK.height) / WORDMARK.width)}`;
await png(new URL("../public/og.png", import.meta.url).pathname, svg("0 0 1200 630", card), 1200, 630);

const kit = process.argv[2];
if (kit) {
  mkdirSync(kit, { recursive: true });
  const save = (name, text) => writeFileSync(`${kit}/${name}`, text);
  save("logo.svg", svg(GLYPH_BOX, glyph(COLORS.squirrel)));
  save("logo-one-colour.svg", svg(GLYPH_BOX, glyph("currentColor")));
  save("wordmark.svg", svg(`0 0 ${WORDMARK.width} ${WORDMARK.height}`, `<path fill="${COLORS.ink}" d="${WORDMARK.d}"/>`));
  save("squirrel.svg", draw(SITTING));
  save("squirrel-empty-paws.svg", draw(SITTING, "", "key"));
  save("squirrel-asleep-on-forest.svg", draw(ASLEEP, COLORS.forest));
  save("squirrel-asleep-on-white.svg", draw(ASLEEP));
  save("app-icon.svg", icon(0.68, 0));
  save("app-icon-background.svg", svg("0 0 1024 1024", ground("g", ...FOREST)));
  save("app-icon-foreground.svg", svg("0 0 1024 1024", placed(COLORS.squirrel, 0.68)));
  await png(`${kit}/app-icon-1024.png`, icon(0.68, 0), 1024);
  await png(`${kit}/app-icon-dark-1024.png`, svg("0 0 1024 1024", placed(COLORS.squirrel, 0.68)), 1024);
  await png(`${kit}/app-icon-tinted-1024.png`, svg("0 0 1024 1024", `<rect width="1024" height="1024" fill="#000"/>${placed("#fff", 0.68)}`), 1024);
  await png(`${kit}/squirrel.png`, draw(SITTING), 1832, 1612);
}
await browser.close();
