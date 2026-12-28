/** Exports what the workers read: the site's pages and files, and the engine's data. */

import type { ComponentChildren, VNode } from "preact";
import { jsx } from "preact/jsx-runtime";
import { render } from "preact-render-to-string";
import type { Shell, Shells } from "./shell.ts";
import { Base, SCRIPTS } from "../pages/base.tsx";
import type { File, Meta, Page, Site } from "../pages/page.ts";
import { arpoja } from "../pages/arpoja.tsx";
import { arpojaLause } from "../pages/arpoja-lause.tsx";
import { ehdot } from "../pages/ehdot.tsx";
import { esimerkit } from "../pages/esimerkit.ts";
import { etusivu } from "../pages/etusivu.tsx";
import { Free } from "../pages/free.tsx";
import { FOUND, haku, PARTS } from "../pages/haku.tsx";
import { kaannos } from "../pages/kaannos.tsx";
import { kirjaudu } from "../pages/kirjaudu.tsx";
import { koodi } from "../pages/koodi.tsx";
import { muokkaus } from "../pages/muokkaus.tsx";
import { oikoluku } from "../pages/oikoluku.tsx";
import { omat } from "../pages/omat.tsx";
import { pahkina } from "../pages/pahkina.tsx";
import { Plus } from "../pages/plus.tsx";
import { puuttuu } from "../pages/puuttuu.tsx";
import { sanat } from "../pages/sanat.tsx";
import { Termi, WORD } from "../pages/termi.tsx";
import { tietoa } from "../pages/tietoa.tsx";
import { tietosuoja } from "../pages/tietosuoja.tsx";
import { tilastot } from "../pages/tilastot.tsx";
import { tili } from "../pages/tili.tsx";
import { tyhmennys } from "../pages/tyhmennys.tsx";
import { REPORT, Virhe } from "../pages/virhe.tsx";
import wordScript from "../web/ts/word.ts" with { type: "file" };
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { basename, dirname } from "node:path";
import { crc32 } from "node:zlib";
import { handle } from "../../engine/src/answer.ts";
import { App, PAGED, type Manifest } from "../../engine/src/app.ts";
import { BLOCK } from "../../engine/src/blob.ts";
import { browse } from "./browse.ts";
import { namesOf, type Concept } from "./concepts.ts";
import { each } from "./each.ts";
import { DICT, indexOf, type Index, KOTUS, SURU, openDict } from "./engine.ts";
import type { English } from "./english.ts";
import { Etym } from "./etym.ts";
import { Examples } from "./examples.ts";
import { Digest, HERE, byWord, read, share, written, type Shared } from "./files.ts";
import { days } from "./game/index.ts";
import { count, pools } from "./game/pools.ts";
import { hints } from "./hints.ts";
import { slots } from "./numbers.ts";
import { spaced, word } from "../../engine/src/out.ts";
import { Book, type Sources } from "./page.ts";
import { random } from "./random/index.ts";
import { Rhymes } from "./rhymes.ts";
import { Senses, firsts } from "./senses.ts";
import { lists, modern, stats, type Modern } from "./stats.ts";
import type { Swedish } from "./swedish.ts";
import type { Synonyms } from "./synonyms.ts";
import { hash, norm, order, sum } from "./text.ts";
import { words } from "./words.ts";

const PACKS = 16_384;
const DAY = 86_400_000;
const PER_SITEMAP = 50_000;
/** PART is the most the engine loads of a file at once. */
const PART = 1 << 20;
/** HOST is where the site is, for what must have a whole address. */
const HOST = "https://s.aapelix.dev";
const HEADERS = `/a/*
  Cache-Control: public, max-age=31536000, immutable
/logo.png
  Cache-Control: public, max-age=86400
`;

/** Saved is a file that was written: its name, digest and size. */
type Saved = [string, string, number];

function save(dir: string, name: string, body: Uint8Array | string): Saved {
	const b = typeof body === "string" ? Buffer.from(body) : body;
	const path = `${dir}/${name}`;
	fs.mkdirSync(dirname(path), { recursive: true });
	fs.writeFileSync(path, b);
	return [name, new Digest().add(b).hex, b.length];
}

/** Out is a folder to write, and its files. */
class Out {
	readonly dir: string;
	readonly saved: Saved[] = [];

	constructor(dir: string) {
		this.dir = dir;
	}

	write(name: string, body: Uint8Array | string): void {
		this.saved.push(save(this.dir, name, body));
	}

	/** manifest lists the files that a durable object keeps, and gives the digest of the list. */
	manifest(root: string): string {
		const kept = this.saved.filter(([name]) => name.startsWith(root) && !name.includes("sitemap") && !name.endsWith("robots.txt"));
		const all = kept.map(([name, sum]) => [name.slice(root.length), sum]).sort((a, b) => order(a[0], b[0]));
		const b = JSON.stringify(Object.fromEntries(all));
		this.write(`${root}manifest`, b);
		const size = sum(this.saved.map((s) => s[2]));
		console.log(`${this.dir}: ${this.saved.length} files, ${Math.floor(size / 2 ** 20)} MB`);
		return new Digest().add(Buffer.from(b)).hex;
	}
}

/** Asset is a file served under its hash, so that browsers keep it for good. */
interface Asset {
	name: string;
	path: string;
	body: Uint8Array;
}

function asset(name: string, body: Uint8Array): Asset {
	return { name, path: `/a/${crc32(body).toString(16).padStart(8, "0")}/${name}`, body };
}

/** scripts bundles the scripts of the pages. */
async function scripts(): Promise<Asset[]> {
	const own = Object.values(PAGES).flatMap(({ script, worker }: Meta) => [script, worker]);
	const entrypoints = [...new Set([...Object.values(SCRIPTS), wordScript, ...own])].filter((file) => file !== undefined);
	const { outputs } = await Bun.build({ entrypoints, target: "browser", minify: true });
	return Promise.all(outputs.map(async (o) => asset(basename(o.path), new Uint8Array(await o.arrayBuffer()))));
}

async function assets(): Promise<Asset[]> {
	const web = `${HERE}/web`;
	const out = ["img", "font"].flatMap((dir) => fs.readdirSync(`${web}/${dir}`).map((f) => asset(f, fs.readFileSync(`${web}/${dir}/${f}`))));
	return [...out, ...(await scripts())];
}

/** commit names the commit that is checked out, with a + if files differ from it. */
function commit(): string {
	return execFileSync("git", ["describe", "--always", "--exclude=*", "--dirty=+"], { cwd: HERE, encoding: "utf8" }).trim();
}

/** Pages writes whole pages from what is in pages/. */
class Pages implements Site {
	readonly host = HOST;
	readonly version = commit();
	readonly assets: Asset[];
	private theme: string;

	constructor(all: Asset[]) {
		const isTheme = (a: Asset) => a.name === "theme.js";
		this.theme = new TextDecoder().decode(all.find(isTheme)!.body);
		this.assets = all.filter((a) => !isTheme(a));
	}

	add(name: File, body: Uint8Array): void {
		this.assets.push(asset(name, body));
	}

	path(name: File): string {
		return this.find(name);
	}

	script(file: string): string {
		return this.find(`${basename(file, ".ts")}.js`);
	}

	private find(name: string): string {
		return this.assets.find((a) => a.name === name)!.path;
	}

	whole(meta: Meta, children: ComponentChildren): string {
		return `<!doctype html>${render(jsx(Base, { meta, site: this, theme: this.theme, children }))}`;
	}

	page<Needs>(page: Page<Needs>, needs: Needs): string {
		return this.whole(page, page.main(needs));
	}

	/** engine lays out pages.bin. */
	engine(): Buffer {
		const GAP = "\0";
		const found: Meta = { title: `${GAP} – aaropus`, noindex: true, query: GAP, styles: [PARTS, FOUND] };
		const asked: Meta = { ...esimerkit, title: `${GAP} – esimerkit – aaropus`, noindex: true };
		const whole = [this.whole(found, GAP), this.page(haku, {}), this.whole(asked, GAP), this.whole(esimerkit, GAP)];
		return written((w) => [...whole.flatMap((s) => s.split(GAP)), this.page(puuttuu, {})].forEach((s) => w.str(s)));
	}
}

/** shell cuts a page at each gap, which has the name of its slot after it. */
function shell(page: string): Shell {
	const [first, ...rest] = page.split("\0");
	return { parts: [first, ...rest.map((s) => s.slice(1))], slots: rest.map((s) => s[0]).join("") };
}

/** account has the pages of the account. */
function account(p: Pages): Shells["account"] {
	const [note, email, used, until] = ["\0n", "\0e", "\0u", "\0d"];
	const own = (plan: VNode) => shell(p.page(tili, { note, email, used, plan }));
	return { signIn: shell(p.page(kirjaudu, { note, email })), code: shell(p.page(koodi, { note, email })), ownFree: own(jsx(Free, {})), ownPlus: own(jsx(Plus, { until })) };
}

function wordShell(p: Pages): Shell {
	const main = [jsx(Termi, { main: "\0m", word: "\0w", url: `${HOST}\0p`, site: p }), jsx(Virhe, {})];
	return shell(p.whole({ title: "\0t – aaropus", description: "\0d", path: "\0p", asks: "\0q", script: wordScript, styles: [WORD, PARTS, REPORT] }, main));
}

const gzip = (b: Uint8Array<ArrayBuffer> | string) => Buffer.from(Bun.gzipSync(b, { library: "libdeflate" }).buffer);

/** pack writes what differs in the page of each word, in packs of words whose keys have the same shard. */
export function pack({ sources, dir, shards }: { sources: Sources; dir: string; shards: string[][] }) {
	const book = new Book(sources);
	return (i: number): Saved => {
		const index: [string, number[]][] = [];
		const body: Buffer[] = [];
		let at = 0;
		for (const key of shards[i]) {
			const p = book.page(key);
			if (!p) continue;
			const b = gzip([p.description, p.word, p.path, p.main].join("\0"));
			body.push(b);
			index.push([key, [at, b.length]]);
			at += b.length;
		}
		return save(dir, `_/w/${i}`, Buffer.concat([Buffer.from(`${JSON.stringify(Object.fromEntries(index))}\n`), ...body]));
	};
}

async function packs(site: Out, ix: Index, sources: Sources): Promise<void> {
	const shards: string[][] = Array.from({ length: PACKS }, () => []);
	const keys = new Set(Array.from(ix.all(), ([, r]) => norm(r.lemma)));
	for (const key of keys) shards[hash(key) % PACKS].push(key);
	site.saved.push(...(await each(import.meta.url, pack, { sources, dir: site.dir, shards }, PACKS)));
	console.log(`${keys.size} words`);
}

function sitemaps(site: Out, ix: Index, senses: Senses): void {
	const XML = '<?xml version="1.0" encoding="UTF-8"?>';
	const SCHEMA = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
	let all = "";
	for (let n = 0; n * PER_SITEMAP < ix.n; n++) {
		let s = "";
		let last = "";
		for (let id = n * PER_SITEMAP; id < Math.min(ix.n, (n + 1) * PER_SITEMAP); id++) {
			const { lemma, source } = ix.rec(id);
			if (lemma === last || (source !== KOTUS && source < SURU && !senses.of(id).length)) continue;
			last = lemma;
			s += `<url><loc>${HOST}${word(lemma)}</loc></url>`;
		}
		site.write(`_/page/sitemap-${n}.xml`, `${XML}<urlset ${SCHEMA}>${s}</urlset>`);
		all += `<sitemap><loc>${HOST}/sitemap/${n}.xml</loc></sitemap>`;
	}
	site.write("_/page/sitemap.xml", `${XML}<sitemapindex ${SCHEMA}>${all}</sitemapindex>`);
	site.write("_/page/robots.txt", `User-agent: *\nDisallow: /api/\nDisallow: /s?\nSitemap: ${HOST}/sitemap.xml\n`);
}

/** wordPage has the words of each first letter in a file of its own. */
function wordPage(site: Out, pages: Pages, modern: Modern[]): string {
	const PLAIN: Record<string, string> = { å: "aa", ä: "ae", ö: "oe" };
	const all = lists(modern);
	const files = all.map(([c, list]) => {
		const { path, body } = asset(`sanat-${PLAIN[c] ?? c}.txt`, Buffer.from(list));
		site.write(path.slice(1), body);
		return [c, path];
	});
	return pages.page(sanat, { files: JSON.stringify(files), count: spaced(modern.length), letters: all.map(([c]) => c) });
}

/** engine writes the engine's files: those kept in memory in parts, and the rest in blocks. */
function engine(out: Out, files: Record<string, Uint8Array>): void {
	for (const [name, b] of Object.entries(files)) {
		const [path, size] = PAGED.includes(name) ? [name, BLOCK] : [`hot/${name}`, PART];
		for (let i = 0; i * size < b.length; i++) out.write(`${path}/${i}`, b.subarray(i * size, (i + 1) * size));
	}
}

/** answered asks the engine for a page. */
async function answered(dist: string, data: Manifest, path: string): Promise<string> {
	const app = await App.open(data, (name) => new Uint8Array(fs.readFileSync(`${dist}/engine/${name}`)).buffer);
	return (await handle(app, "GET", path)).text();
}

/** packed puts files in one for the browser, with their sizes first. */
function packed(...files: Uint8Array[]): Buffer {
	return gzip(Buffer.concat([written((w) => files.forEach((f) => w.u32(f.length))), ...files]));
}

/** browseAlone lays out browse.bin in a thread of its own, as most of the work can't be shared. */
export function browseAlone({ dict, senses, ex }: Pick<Sources, "dict" | "senses" | "ex">) {
	return async (): Promise<[Shared, number]> => {
		const [b, hot] = await browse(indexOf(dict), new Senses(senses), new Examples(ex));
		return [share(b), hot];
	};
}

/** PLAIN are the pages that need nothing but the site. */
const PLAIN = { etusivu, tietoa, tietosuoja, ehdot, tyhmennys, arpoja, "arpoja-lause": arpojaLause, kaannos, omat, pahkina };
export const PAGES = { ...PLAIN, muokkaus, oikoluku, sanat, tilastot };

export async function exportSite(data: string, dist: string): Promise<void> {
	const dict = openDict(data);
	const ix = indexOf(dict);
	const senses = Senses.open(data);
	const ex = Examples.read(read(`${data}/examples.jsonl`));
	const swedish = read(`${data}/sv.jsonl`);
	const pages = new Pages(await assets());
	const defs = firsts(senses);
	const [examples, examplesHot] = ex.write();
	const browsing = each(import.meta.url, browseAlone, { dict, senses: senses.file, ex: ex.rows }, 1);
	const today = modern(ix);
	const counts = await count(ix, ex);
	const said = await words(ix, senses, ex);
	const drawn = await random(dict, ix, ex, counts.counts);
	const games = await days(dict, await pools(dict, ix, senses, ex, today, counts), Math.floor(Date.now() / DAY));
	const numbers = await stats(today, ex);
	const rhymes = await Rhymes.build(dict, ex);
	const [[browsed, browsedHot]] = await browsing;
	const files: Record<string, Uint8Array> = {
		...Object.fromEntries(DICT.map((name, i) => [name, new Uint8Array(dict[i])])),
		"first.bin": defs,
		"words.bin": said,
		"pages.bin": pages.engine(),
		"examples.hot": examples.subarray(0, examplesHot),
		"browse.hot": new Uint8Array(browsed, 0, browsedHot),
		"random.bin": drawn,
		"hints.json": hints(ix, senses, swedish),
		"examples.bin": examples,
		"browse.bin": new Uint8Array(browsed),
	};
	const [entries, postings, forms] = Object.values(files);
	// The proofreader needs no more than the first parts of words.bin.
	const spell = packed(entries, postings, forms, said.subarray(0, said.readUInt32LE(4 * 2)));
	const edit = packed(said, defs);
	pages.add("spell.bin", spell);
	pages.add("edit.bin", edit);

	for (const old of ["engine", "site/_"]) fs.rmSync(`${dist}/${old}`, { recursive: true, force: true });
	const engineOut = new Out(`${dist}/engine`);
	engine(engineOut, files);
	const sizes = Object.fromEntries(Object.entries(files).map(([name, b]) => [name, b.length]));
	const known = { files: engineOut.manifest(""), part: PART, sizes };

	const site = new Out(`${dist}/site`);
	const plain = {
		...Object.fromEntries(Object.entries(PLAIN).map(([name, page]) => [name, pages.page(page, { site: pages })])),
		muokkaus: pages.page(muokkaus, { site: pages, size: spell.length + edit.length }),
		oikoluku: pages.page(oikoluku, { site: pages, size: spell.length }),
		tilastot: pages.page(tilastot, slots(numbers)),
		sanat: wordPage(site, pages, today),
		esimerkit: await answered(dist, { ...known, version: "" }, "/esimerkit"),
	};
	sitemaps(site, ix, senses);
	for (const a of pages.assets) site.write(a.path.slice(1), a.body);
	site.write("logo.png", pages.assets.find((a) => a.name === "logo.png")!.body);
	site.write("_headers", HEADERS);

	games.forEach((game, i) => site.write(`_/game/${i}`, game));

	const etym = Etym.open(data).file;
	const more = {
		swedish: byWord<Swedish>(swedish, (a) => a.words),
		english: byWord<English>(read(`${data}/en.jsonl`), (a) => [a.word]),
		synonyms: byWord<Synonyms>(read(`${data}/synonyms.jsonl`), (s) => s.words),
		concepts: byWord<Concept>(read(`${data}/yso.jsonl`), namesOf),
	};
	await packs(site, ix, { dict, senses: senses.file, ex: ex.rows, rhymes, etym, ...more, defs: share(defs) });

	const shells = { pages: plain, account: account(pages), missing: pages.page(puuttuu, {}), word: wordShell(pages) };
	const served: Omit<Shells, "version"> = { ...shells, days: games.length, files: site.manifest("_/"), packs: PACKS };
	// The addresses change with the files.
	const paths = pages.assets.map((a) => a.path);
	const version = new Digest().add(Buffer.from(JSON.stringify([known, served, paths]))).hex;
	fs.writeFileSync(`${dist}/data.json`, JSON.stringify({ ...known, version } satisfies Manifest));
	fs.writeFileSync(`${dist}/shell.json`, JSON.stringify({ ...served, version } satisfies Shells));
}
