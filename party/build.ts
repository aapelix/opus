/** Writes what the browser needs of the games into a folder. */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { fonts } from "../sana/pages/fonts.ts";
import { css } from "../sana/pages/style.ts";
import { STYLES } from "./web/look.ts";

const HERE = import.meta.dir;
const IMMUTABLE = "public, max-age=31536000, immutable";
const TITLE = "aaropus kekkerit";
const ABOUT = "Piirrä, arvaa ja naura kaverien kanssa. Kolme suomenkielistä seurapeliä selaimessa, ilman tilejä.";
const HOST = "https://p.aapelix.dev";

const [dist] = process.argv.slice(2);
if (!dist) throw new Error("usage: bun party/build.ts <dist>");

rmSync(dist, { recursive: true, force: true });
mkdirSync(`${dist}/a`, { recursive: true });

/** save writes a file under a name that changes with it, so that browsers keep it for good, and gives its address. */
function save(name: string, body: Uint8Array): string {
	const path = `/a/${crc32(body).toString(16).padStart(8, "0")}-${name}`;
	writeFileSync(dist + path, body);
	return path;
}

const kept = new Map(
	["font/KatagamiSans.woff2", "font/KatagamiSansRare.woff2", "img/logo.png", "img/preview.png"].map((file) => [
		file.replace(/.*\//, ""),
		save(file.replace(/.*\//, ""), readFileSync(`${HERE}/../sana/web/${file}`)),
	]),
);
const path = (file: string) => kept.get(file)!;

const built = await Bun.build({ entrypoints: [`${HERE}/web/main.tsx`], target: "browser", minify: true });
const [script] = built.outputs;
const main = save("main.js", new Uint8Array(await script.arrayBuffer()));
const styles = fonts({ host: HOST, version: "", path, script: () => "" }) + STYLES.map(css).join("");
writeFileSync(
	`${dist}/index.html`,
	`<!doctype html><html lang="fi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content"><title>${TITLE}</title><meta name="description" content="${ABOUT}"><meta name="theme-color" content="#8db7ff"><meta property="og:title" content="${TITLE}"><meta property="og:description" content="${ABOUT}"><meta property="og:image" content="${HOST}${path("preview.png")}"><meta property="og:type" content="website"><link rel="icon" type="image/png" href="${path("logo.png")}"><link rel="preload" href="${path("KatagamiSans.woff2")}" as="font" type="font/woff2" crossorigin><style>${styles}</style><script type="module" src="${main}"></script></head><body data-world="home"><div id="app"></div><noscript>Pelit tarvitsevat JavaScriptin.</noscript></body></html>`,
);
writeFileSync(`${dist}/_headers`, `/a/*\n  Cache-Control: ${IMMUTABLE}\n/*\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: frame-ancestors 'none'\n`);
console.log(`${dist}: ${Math.round((script.size + styles.length) / 1024)} kB of script and styles`);
