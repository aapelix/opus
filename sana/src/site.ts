/** Exports what the workers read: the site's pages and files, and the engine's data. */

import type { Shell, Shells } from "./shell.ts";
import fs from "node:fs";
import { basename, dirname } from "node:path";
import { crc32 } from "node:zlib";
import { handle } from "../../engine/src/answer.ts";
import { App, PAGED, type Manifest } from "../../engine/src/app.ts";
import { BLOCK } from "../../engine/src/blob.ts";
import { browse } from "./browse.ts";
import { each } from "./each.ts";
import { DICT, indexOf, type Index, KOTUS, openDict } from "./engine.ts";
import { Etym } from "./etym.ts";
import { Examples } from "./examples.ts";
import { Digest, HERE, read, share, written, type Shared } from "./files.ts";
import { days } from "./game/index.ts";
import { count, pools } from "./game/pools.ts";
import { slots } from "./numbers.ts";
import { esc, spaced, word } from "../../engine/src/out.ts";
import { Book, type Sources } from "./page.ts";
import { random } from "./random/index.ts";
import { Rhymes } from "./rhymes.ts";
import { Senses, firsts } from "./senses.ts";
import { lists, modern, stats, type Modern } from "./stats.ts";
import { hash, lines, norm, order, sum } from "./text.ts";
import { cut, words } from "./words.ts";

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

/** STYLES are each joined from files in web/css/. They are in the pages, so that a page shows at once. */
const STYLES: Record<string, string> = {
	site: "site",
	account: "account",
	browse: "browse",
	funny: "write funny",
	manual: "write manual",
	translate: "write translate",
	spell: "write manual spell",
	game: "game",
	omat: "omat",
	random: "write words random",
	words: "words",
	stats: "write stats",
};

/** SCRIPTS are each bundled from the file of the same name in web/ts/. */
const SCRIPTS = "theme site home funny manual translate spell speller game omat random word words stats".split(" ");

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
	const entrypoints = SCRIPTS.map((name) => `${HERE}/web/ts/${name}.ts`);
	const { outputs } = await Bun.build({ entrypoints, target: "browser", minify: true });
	return Promise.all(outputs.map(async (o) => asset(basename(o.path), new Uint8Array(await o.arrayBuffer()))));
}

async function assets(): Promise<Asset[]> {
	const web = `${HERE}/web`;
	const out = ["img", "font"].flatMap((dir) => fs.readdirSync(`${web}/${dir}`).map((f) => asset(f, fs.readFileSync(`${web}/${dir}/${f}`))));
	return [...out, ...(await scripts())];
}

/** styles gives the CSS of the pages by its name in STYLES. */
async function styles(): Promise<Record<string, string>> {
	const css = (part: string) => fs.readFileSync(`${HERE}/web/css/${part}.css`, "utf8");
	const files = Object.fromEntries(Object.entries(STYLES).map(([name, parts]) => [`/${name}.css`, parts.split(" ").map(css).join("")]));
	const { outputs } = await Bun.build({ entrypoints: Object.keys(files), files, minify: true, external: ["*"] });
	const small = outputs.map(async (o) => [basename(o.path, ".css"), (await o.text()).trim()]);
	return Object.fromEntries(await Promise.all(small));
}

const template = (name: string) => fs.readFileSync(`${HERE}/pages/${name}.html`, "utf8");

/** joined joins the lines of a template without what indents them. */
function joined(s: string): string {
	return lines(s)
		.map((l) => l.trim())
		.join("");
}

type Slots = Record<string, string>;

export function fill(s: string, slots: Slots): string {
	return s.replace(/\{([^{}]+)\}/g, (gap, name) => slots[name] ?? gap);
}

/** Meta is what a page says of itself. */
interface Meta {
	title: string;
	description?: string;
	path?: string;
	/** asks is the query of its address, which the canonical one is without. */
	asks?: string;
	css?: string;
	js?: string;
	robots?: string;
	isHome?: boolean;
	query?: string;
	hasFocus?: boolean;
}

/** Head is what a page in pages/ can say of itself. */
type Head = "title" | "description" | "path" | "css" | "js" | "robots";

/** Pages writes whole pages from the templates in pages/. */
class Pages {
	readonly assets: Asset[];
	private styles: Record<string, string>;
	private base: string;
	private bar: string;
	private foot: string;

	constructor(all: Asset[], styles: Record<string, string>) {
		const isTheme = (a: Asset) => a.name === "theme.js";
		const theme = new TextDecoder().decode(all.find(isTheme)!.body);
		this.assets = all.filter((a) => !isTheme(a));
		this.base = this.linked(fill(joined(template("base")), { theme }));
		this.bar = this.linked(joined(template("bar")));
		this.styles = Object.fromEntries(Object.entries(styles).map(([name, css]) => [name, this.fonts(css)]));
		this.foot = joined(template("foot"));
	}

	add(name: string, body: Uint8Array): void {
		this.assets.push(asset(name, body));
	}

	/** linked puts in the addresses of the files that a template names. */
	private linked(s: string): string {
		return fill(s, Object.fromEntries(this.assets.map((a) => [a.name, a.path])));
	}

	/** fonts puts in the addresses of the fonts. */
	private fonts(css: string): string {
		return css.replace(/url\(([^/()]+\.woff2)\)/g, (_, name) => `url(${this.path(name)})`);
	}

	private path(name: string): string {
		return this.assets.find((a) => a.name === name)!.path;
	}

	/** preview is what other sites and apps show of a link to a page. */
	private preview(m: Meta, description: string): string {
		const all = {
			site_name: "aaropus",
			type: "website",
			locale: "fi_FI",
			title: esc(m.title.replace(/ – aaropus$/, "")),
			description,
			url: HOST + m.path + (m.asks ?? ""),
			image: HOST + this.path("preview.png"),
		};
		const tags = Object.entries(all).map(([k, v]) => `<meta property="og:${k}" content="${v}">`);
		return `${tags.join("")}<meta name="twitter:card" content="summary">`;
	}

	whole(m: Meta, main: string): string {
		const description = esc(m.description || "aaropus - suomen kielen sanakirja");
		let links = m.robots ? '<meta name="robots" content="noindex">' : "";
		if (m.path) links += `<link rel="canonical" href="${HOST}${m.path}">${m.robots ? "" : this.preview(m, description)}`;
		const script = (name: string) => `<script type="module" src="${this.path(name)}" data-cfasync="false"></script>`;
		const root = (m.path ?? "").split("/")[1];
		const now = (link: string) => (link === root ? "page" : "false");
		return fill(this.base, {
			description,
			title: esc(m.title),
			links,
			styles: this.styles.site + (m.css ? this.styles[m.css] : ""),
			scripts: script(m.isHome ? "home.js" : "site.js") + (m.js ? script(m.js) : ""),
			bar: m.isHome ? "" : fill(this.bar, { query: esc(m.query ?? ""), focus: m.hasFocus ? " autofocus" : "" }),
			class: m.isHome ? "home" : "page",
			main,
			foot: m.isHome ? "" : fill(this.foot, { omat: now("omat"), tili: now("tili"), tietoa: now("tietoa") }),
		});
	}

	/** page makes a page of pages/, which has first lines on it, then its content. */
	page(name: string, slots: Slots = {}): string {
		const [head, body] = cut(template(name), "\n\n")!;
		const { title, ...m }: Partial<Record<Head, string>> = Object.fromEntries(lines(head).map((l) => cut(l, ": ")!));
		if (!title) throw new Error(`${name}: no title`);
		return this.whole({ ...m, title, isHome: name === "etusivu" }, fill(this.linked(joined(body)), slots));
	}

	/** engine lays out pages.bin. */
	engine(): Buffer {
		const GAP = "\0";
		const search: Meta = { title: "Haku – aaropus", robots: "noindex", hasFocus: true };
		const found: Meta = { title: `${GAP} – aaropus`, robots: "noindex", query: GAP };
		const browse: Meta = { title: "Esimerkit ja sanonnat – aaropus", path: "/esimerkit", css: "browse" };
		const asked: Meta = { ...browse, title: `${GAP} – esimerkit – aaropus`, robots: "noindex" };
		const empty = '<section aria-labelledby="results-title"><h1 id="results-title">Haku</h1><p>Haes ny jotai ees.</p></section>';
		const whole = [this.whole(found, GAP), this.whole(search, empty), this.whole(asked, GAP), this.whole(browse, GAP)];
		return written((w) => [...whole.flatMap((s) => s.split(GAP)), this.page("puuttuu")].forEach((s) => w.str(s)));
	}
}

/** shell cuts a page at each gap, which has the name of its slot after it. */
function shell(page: string): Shell {
	const [first, ...rest] = page.split("\0");
	return { parts: [first, ...rest.map((s) => s.slice(1))], slots: rest.map((s) => s[0]).join("") };
}

/** account has the pages of the account. */
function account(p: Pages): Shells["account"] {
	const of = (name: string, plan = "") => {
		const slots = { plan: plan && joined(template(plan)), note: "\0n", email: "\0e", used: "\0u", until: "\0d" };
		return shell(fill(p.page(name, slots), { until: "\0d" }));
	};
	return { signIn: of("kirjaudu"), code: of("koodi"), ownFree: of("tili", "free"), ownPlus: of("tili", "plus") };
}

function wordShell(p: Pages): Shell {
	const slots = { main: "\0m", word: "\0w", url: `${HOST}\0p`, host: HOST };
	const main = fill(joined(template("termi")), slots) + joined(template("virhe"));
	return shell(p.whole({ title: "\0t – aaropus", description: "\0d", path: "\0p", asks: "\0q", js: "word.js" }, main));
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
			if (lemma === last || (source !== KOTUS && !senses.of(id).length)) continue;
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
	const letters = all.map(([c]) => `<button type="button" data-q="kuvio=${c}">${c}</button>`).join("");
	return pages.page("sanat", { files: esc(JSON.stringify(files)), count: spaced(modern.length), letters });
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

/** speller packs what the proofreader runs on in the browser. */
function speller([entries, postings, forms]: Uint8Array[], words: Buffer): Buffer {
	// It needs no more than the first parts of words.bin.
	const files = [entries, postings, forms, words.subarray(0, words.readUInt32LE(4 * 2))];
	return gzip(Buffer.concat([written((w) => files.forEach((f) => w.u32(f.length))), ...files]));
}

/** browseAlone lays out browse.bin in a thread of its own, as most of the work can't be shared. */
export function browseAlone({ dict, senses, ex }: Pick<Sources, "dict" | "senses" | "ex">) {
	return async (): Promise<[Shared, number]> => {
		const [b, hot] = await browse(indexOf(dict), new Senses(senses), new Examples(ex));
		return [share(b), hot];
	};
}

const PLAIN = [
	...["etusivu", "tietoa", "tietosuoja", "ehdot", "tyhmennys", "tyhmennys-kasin", "arpoja", "arpoja-lause", "kaannos", "oikoluku"],
	...["omat", "pahkina"],
];

export async function exportSite(data: string, dist: string): Promise<void> {
	const dict = openDict(data);
	const ix = indexOf(dict);
	const senses = Senses.open(data);
	const ex = Examples.read(read(`${data}/examples.jsonl`));
	const pages = new Pages(await assets(), await styles());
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
		"examples.bin": examples,
		"browse.bin": new Uint8Array(browsed),
	};
	const spell = speller(Object.values(files), said);
	pages.add("spell.bin", spell);

	for (const old of ["engine", "site/_"]) fs.rmSync(`${dist}/${old}`, { recursive: true, force: true });
	const engineOut = new Out(`${dist}/engine`);
	engine(engineOut, files);
	const sizes = Object.fromEntries(Object.entries(files).map(([name, b]) => [name, b.length]));
	const known = { files: engineOut.manifest(""), part: PART, sizes };

	const site = new Out(`${dist}/site`);
	const all = { host: HOST, size: `${spell.length}`, mb: `${Math.ceil(spell.length / 1_000_000)}` };
	const plain = {
		...Object.fromEntries(PLAIN.map((name) => [name, pages.page(name, all)])),
		tilastot: pages.page("tilastot", slots(numbers)),
		sanat: wordPage(site, pages, today),
		esimerkit: await answered(dist, { ...known, version: "" }, "/esimerkit"),
	};
	sitemaps(site, ix, senses);
	for (const a of pages.assets) site.write(a.path.slice(1), a.body);
	site.write("logo.png", pages.assets.find((a) => a.name === "logo.png")!.body);
	site.write("_headers", HEADERS);

	games.forEach((game, i) => site.write(`_/game/${i}`, game));

	const [etym, swedish] = [Etym.open(data).file, read(`${data}/sv.jsonl`)];
	await packs(site, ix, { dict, senses: senses.file, ex: ex.rows, rhymes, etym, swedish, defs: share(defs) });

	const shells = { pages: plain, account: account(pages), missing: pages.page("puuttuu"), word: wordShell(pages) };
	const served: Omit<Shells, "version"> = { ...shells, days: games.length, files: site.manifest("_/"), packs: PACKS };
	// The addresses change with the files.
	const paths = pages.assets.map((a) => a.path);
	const version = new Digest().add(Buffer.from(JSON.stringify([known, served, paths]))).hex;
	fs.writeFileSync(`${dist}/data.json`, JSON.stringify({ ...known, version } satisfies Manifest));
	fs.writeFileSync(`${dist}/shell.json`, JSON.stringify({ ...served, version } satisfies Shells));
}
