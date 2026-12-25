/** Exports what the workers read: the site's pages and files, and the engine's data. */

import fs from "node:fs";
import { dirname } from "node:path";
import { crc32, gzipSync } from "node:zlib";
import { Wasm, type Data } from "../../cloudflare/engine/wasm.ts";
import { browse } from "./browse.ts";
import { each } from "./each.ts";
import { DICT, Index, KOTUS, openDict } from "./engine.ts";
import { Etym } from "./etym.ts";
import { Examples } from "./examples.ts";
import { Digest, HERE, fnv, read, share, written, type Shared } from "./files.ts";
import { days } from "./game/index.ts";
import { count, pools } from "./game/pools.ts";
import { slots } from "./numbers.ts";
import { esc, spaced, word } from "./out.ts";
import { Book, type Sources } from "./page.ts";
import { random } from "./random/index.ts";
import { Rhymes } from "./rhymes.ts";
import { Senses, firsts } from "./senses.ts";
import { lists, modern, stats, type Modern } from "./stats.ts";
import { lines, norm, order, sum } from "./text.ts";
import { cut, words } from "./words.ts";

const PACKS = 16_384;
const PER_SITEMAP = 50_000;
/** PART is the most the engine loads of a file at once. */
const PART = 1 << 20;
/** BLOCK is how much it loads of the files that it reads in blocks, as in engine/src/blob.rs. */
const BLOCK = 1 << 16;
/** FILES are those that the engine keeps in memory, and PAGED the rest, as in engine/src/lib.rs. */
const FILES = [...DICT, "first.bin", "words.bin", "pages.bin", "examples.hot", "browse.hot", "random.bin"];
const PAGED = ["examples.bin", "browse.bin"];
/** HOST is where the site is, for what must have a whole address. */
const HOST = "https://s.aapelix.dev";
const HEADERS = `/a/*
  Cache-Control: public, max-age=31536000, immutable
/logo.png
  Cache-Control: public, max-age=86400
`;

/** BUNDLES are the styles and scripts, each joined from files in web/. */
const BUNDLES: Record<string, string> = {
	"site.css": "site",
	"site.js": "base toggle streak mine track",
	"home.js": "toggle streak track",
	"account.css": "account",
	"browse.css": "browse",
	"funny.css": "write funny",
	"funny.js": "write funny",
	"manual.css": "write manual",
	"manual.js": "write manual",
	"translate.css": "write translate",
	"translate.js": "write ai translate",
	"spell.css": "write manual spell",
	"spell.js": "write spell",
	"speller.js": "speller",
	"game.css": "game",
	"game.js": "game",
	"omat.css": "omat",
	"omat.js": "omat",
	"random.css": "write words random",
	"random.js": "random",
	"word.js": "word link",
	"words.css": "words",
	"words.js": "words",
	"stats.css": "write stats",
	"stats.js": "write stats",
};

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

function assets(): Asset[] {
	const web = `${HERE}/web`;
	const out = ["img", "font"].flatMap((dir) => fs.readdirSync(`${web}/${dir}`).map((f) => asset(f, fs.readFileSync(`${web}/${dir}/${f}`))));
	const font = out.find((a) => a.name.endsWith(".woff2"))!;
	for (const [name, parts] of Object.entries(BUNDLES)) {
		const kind = name.slice(name.lastIndexOf(".") + 1);
		const body = parts.split(" ").map((part) => fs.readFileSync(`${web}/${kind}/${part}.${kind}`, "utf8"));
		out.push(asset(name, Buffer.from(body.join("").replaceAll(font.name, font.path))));
	}
	return out;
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

/** Pages writes whole pages from the templates in pages/. */
class Pages {
	readonly assets = assets();
	private base: string;
	private bar: string;
	private foot: string;

	constructor() {
		const theme = fs.readFileSync(`${HERE}/web/js/theme.js`, "utf8");
		this.base = this.linked(fill(joined(template("base")), { theme }));
		this.bar = this.linked(joined(template("bar")));
		this.foot = joined(template("foot"));
	}

	add(name: string, body: Uint8Array): void {
		this.assets.push(asset(name, body));
	}

	/** linked puts in the addresses of the files that a template names. */
	private linked(s: string): string {
		return fill(s, Object.fromEntries(this.assets.map((a) => [a.name, a.path])));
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
			styles: m.css ? `<link rel="stylesheet" href="${this.path(m.css)}">` : "",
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
		const m = Object.fromEntries(lines(head).map((l) => cut(l, ": ")!)) as unknown as Meta;
		return this.whole({ ...m, isHome: name === "etusivu" }, fill(this.linked(joined(body)), slots));
	}

	/** engine lays out pages.bin, for engine::pages to read. */
	engine(): Buffer {
		const GAP = "\0";
		const search: Meta = { title: "Haku – aaropus", robots: "noindex", hasFocus: true };
		const found: Meta = { title: `${GAP} – aaropus`, robots: "noindex", query: GAP };
		const browse: Meta = { title: "Esimerkit ja sanonnat – aaropus", path: "/esimerkit", css: "browse.css" };
		const asked: Meta = { ...browse, title: `${GAP} – esimerkit – aaropus`, robots: "noindex" };
		const empty = '<section aria-labelledby="results-title"><h1 id="results-title">Haku</h1><p>Haes ny jotai ees.</p></section>';
		const whole = [this.whole(found, GAP), this.whole(search, empty), this.whole(asked, GAP), this.whole(browse, GAP)];
		return written((w) => [...whole.flatMap((s) => s.split(GAP)), this.page("puuttuu")].forEach((s) => w.str(s)));
	}
}

/**
 * Shell is a page cut where its slots go. slots names them: for an account
 * page n note, e email, u used, d until, and for the page of a word t title,
 * d description, w word, p path, q query, m main.
 */
interface Shell {
	parts: string[];
	slots: string;
}

/** shell cuts a page at each gap, which has the name of its slot after it. */
function shell(page: string): Shell {
	const [first, ...rest] = page.split("\0");
	return { parts: [first, ...rest.map((s) => s.slice(1))], slots: rest.map((s) => s[0]).join("") };
}

/** account has the pages of the account. */
function account(p: Pages) {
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

const gzip = (b: Uint8Array | string) => gzipSync(b, { level: 9 });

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
	for (const key of keys) shards[fnv(key) % PACKS].push(key);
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
function answered(dist: string, data: Data, path: string): Uint8Array {
	const file = (name: string) => Uint8Array.from(fs.readFileSync(`${dist}/engine/${name}`)).buffer;
	const wasm = new Wasm(new WebAssembly.Module(fs.readFileSync(`${dist}/engine.wasm`)), data, file);
	for (const { name, at } of wasm.parts()) wasm.put(at, file(name));
	wasm.start();
	const answer = wasm.handle("GET", path);
	if (answer.missing) throw new Error("a block is missing");
	return answer.body;
}

/** speller packs what the proofreader runs on in the browser, as engine/src/spell.rs reads it. */
function speller([entries, postings, forms]: Uint8Array[], words: Buffer): Buffer {
	// It needs no more than the first parts of words.bin.
	const files = [entries, postings, forms, words.subarray(0, words.readUInt32LE(4 * 2))];
	return gzip(Buffer.concat([written((w) => files.forEach((f) => w.u32(f.length))), ...files]));
}

/** browseAlone lays out browse.bin in a thread of its own, as most of the work can't be shared. */
export function browseAlone({ dict, senses, ex }: Pick<Sources, "dict" | "senses" | "ex">) {
	return async (): Promise<[Shared, number]> => {
		const [b, hot] = await browse(new Index(dict), new Senses(senses), new Examples(ex));
		return [share(b), hot];
	};
}

const PLAIN = [
	...["etusivu", "tietoa", "tietosuoja", "ehdot", "tyhmennys", "tyhmennys-kasin", "arpoja", "arpoja-lause", "kaannos", "oikoluku"],
	...["omat", "pahkina"],
];

export async function exportSite(data: string, dist: string): Promise<void> {
	const dict = openDict(data);
	const ix = new Index(dict);
	const senses = Senses.open(data);
	const ex = Examples.read(read(`${data}/examples.jsonl`));
	const pages = new Pages();
	const defs = firsts(senses);
	const [examples, examplesHot] = ex.write();
	const browsing = each(import.meta.url, browseAlone, { dict, senses: senses.file, ex: ex.rows }, 1);
	const today = modern(ix);
	const counts = await count(ix, ex);
	const said = await words(ix, senses, ex);
	const drawn = await random(dict, ix, ex, counts.counts);
	const games = await days(dict, await pools(dict, ix, senses, ex, today, counts));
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
	pages.add("engine.wasm", fs.readFileSync(`${dist}/engine.wasm`));

	for (const old of ["engine", "site/_"]) fs.rmSync(`${dist}/${old}`, { recursive: true, force: true });
	const engineOut = new Out(`${dist}/engine`);
	engine(engineOut, files);
	const sizes = Object.fromEntries(Object.entries(files).map(([name, b]) => [name, b.length]));
	const known = { files: engineOut.manifest(""), hot: FILES, part: PART, sizes };

	const site = new Out(`${dist}/site`);
	const page = (name: string, body: Uint8Array | string) => site.write(`_/page/${name}`, body);
	const all = { host: HOST, size: `${spell.length}`, mb: `${Math.ceil(spell.length / 1_000_000)}` };
	for (const name of PLAIN) page(name, pages.page(name, all));
	page("tilastot", pages.page("tilastot", slots(numbers)));
	page("sanat", wordPage(site, pages, today));
	page("esimerkit", answered(dist, { ...known, version: "" }, "/esimerkit"));
	sitemaps(site, ix, senses);
	for (const a of pages.assets) site.write(a.path.slice(1), a.body);
	site.write("logo.png", pages.assets.find((a) => a.name === "logo.png")!.body);
	site.write("_headers", HEADERS);

	games.forEach((game, i) => site.write(`_/game/${i}`, game));

	const [etym, swedish] = [Etym.open(data).file, read(`${data}/sv.jsonl`)];
	await packs(site, ix, { dict, senses: senses.file, ex: ex.rows, rhymes, etym, swedish, defs: share(defs) });

	const shells = { account: account(pages), missing: pages.page("puuttuu"), word: wordShell(pages) };
	const served = { ...shells, days: games.length, files: site.manifest("_/"), packs: PACKS };
	// The addresses change with the files, engine.wasm too.
	const paths = pages.assets.map((a) => a.path);
	const version = new Digest().add(Buffer.from(JSON.stringify([known, served, paths]))).hex;
	fs.writeFileSync(`${dist}/data.json`, JSON.stringify({ ...known, version }));
	fs.writeFileSync(`${dist}/shell.json`, JSON.stringify({ ...served, version }));
}
