/** Writes the pages. What goes around them is in pages.bin. */

import type { App } from "./app.ts";
import type { Sort } from "./browse.ts";
import { Reader } from "./data.ts";
import type { Hit, Index, Part } from "./dict.ts";
import { explain, type Piece } from "./explain.ts";
import { bold, esc, link, path, posNames, query, source, spaced, word } from "./out.ts";
import { norm, short, take, trim } from "./text.ts";
import type { Suggestions } from "./thesaurus.ts";
import type { Defs, Saying } from "./words.ts";

/** Pages are cut where the query and the content go; see sana/src/site.ts. */
export class Pages {
	readonly search: string[];
	readonly empty: string;
	readonly found: string[];
	readonly browse: string[];
	readonly missing: string;

	constructor(b: Uint8Array) {
		const r = new Reader(b);
		this.search = [r.str(), r.str(), r.str(), r.str()];
		this.empty = r.str();
		this.found = [r.str(), r.str(), r.str()];
		this.browse = [r.str(), r.str()];
		this.missing = r.str();
	}
}

const PER_PAGE = 50;
const LONGEST = 200;

const SORTS: [string, string, Sort][] = [
	["lahde", "lähteen mukaan", "source"],
	["aakkoset", "aakkosjärjestys", "alphabet"],
	["lyhyin", "lyhyin ensin", "shortest"],
	["pisin", "pisin ensin", "longest"],
	["uusin", "uusin ensin", "newest"],
	["vanhin", "vanhin ensin", "oldest"],
];

/** The tabs, each with the kinds of items it has. */
const TABS: [string, string, number[]][] = [
	["", "Kaikki", []],
	["sanonnat", "Sanonnat", [0, 1]],
	["kirjat", "Kirjat", [2]],
	["wikisanakirja", "Wikisanakirja", [3]],
	["eduskunta", "Eduskunta", [4]],
	["finlex", "Finlex", [5]],
	["wikipedia", "Wikipedia", [6]],
	["tatoeba", "Tatoeba", [7]],
];
/** OLD are names that tabs had before. */
const OLD: Record<string, string> = { sananlasku: "sanonnat", sananlaskut: "sanonnat" };

const NOTHING = "<p>Ei löytyny mitään.</p>";

/** formOf gives the address of a word's page that explains the form found. */
function formOf(h: Hit): string {
	return word(h.lemma) + (h.form === h.lemma ? "" : `?muoto=${path(h.form)}`);
}

/** about gives the start of the definition of a word between two tags. */
function about({ defs, ix }: App, lemma: string, n: number, open: string, end: string): string {
	const text = defs.of(ix, lemma)?.text;
	return text ? open + esc(short(text, n)) + end : "";
}

/** search gives the page for a query, or where to go if it is a word. */
export function search(app: App, asked: string): { page: string } | { to: string } {
	const { ix, defs, pages } = app;
	const q = trim(asked);
	const [one, ...more] = ix.exact(q);
	if (one && !more.length) return { to: formOf(one) };
	if (!q) return { page: pages.empty };
	const [hits, isClose] = ix.search(q);
	const parts = ix.partsOfUnknown(q);
	const [title, input, start, end] = pages.search;
	const text = esc(q);
	let s = `${title}${text}${input}${text}${start}<section aria-labelledby="results-title"><h1 id="results-title">${text}</h1>`;
	if (isClose && hits.length) s += '<p role="status">Meinaakko tätä? </p>';
	else if (isClose && !parts.length) s += '<p role="status">Ei tuloksia. Tarkista kirjoitusasu tai kokeile lyhyempää hakua.</p>';
	s += compound(ix, defs, parts);
	if (hits.length) s += `<ul aria-label="Hakutulokset" class="hits">${hits.map((h) => hit(app, h)).join("")}</ul>`;
	else if (!isClose && !parts.length) s += NOTHING;
	return { page: `${s}</section>${end}` };
}

function hit(app: App, h: Hit): string {
	const pos = posNames(app.ix.rec(h.id).pos);
	let s = `<li><a href="${formOf(h)}"><b>${esc(h.lemma)}</b> `;
	if (h.form !== h.lemma) s += `<span class="chip">muoto ${esc(h.form)}</span> `;
	if (pos) s += `<span class="chip">${pos}</span>`;
	return `${s}</a> ${about(app, h.lemma, 140, "<p>", "</p>")}</li>`;
}

export function suggestions(app: App, q: string): string {
	const { ix, words } = app;
	const one = (id: number, i: number) => {
		const { lemma } = ix.rec(id);
		const start = `<a id="suggest-${i}" role="option" aria-selected="false" tabindex="-1" href="${word(lemma)}"><b>${esc(lemma)}</b> `;
		return `${start}${about(app, lemma, 64, "<span>", "</span>")}</a>`;
	};
	return words.suggest(ix, q).map(one).join("");
}

/** searched explains the form that a word was searched with. */
export function searched({ ix }: App, lemma: string, form: string): string {
	const ways = norm(form) === norm(lemma) ? [] : explain(ix, lemma, form);
	if (!ways.length) return "";
	const way = (pieces: Piece[]) => {
		const isWhole = pieces.length === 1;
		const shown = isWhole ? [{ ...pieces[0], text: form }] : pieces;
		return `${isWhole ? "" : sum(pieces.map((p) => p.text))}<dl class="parts">${meanings(shown)}</dl>`;
	};
	return `<section><h2>${esc(form)}</h2>${ways.map(way).join("")}</section>`;
}

/** wholeNumber reads digits, or gives nothing. */
export function wholeNumber(s: string): number | undefined {
	return /^\+?\d+$/.test(s) ? Number(s) : undefined;
}

export async function browse(app: App, asked: string, tabName: string, sortName: string, pageName: string): Promise<string> {
	const q = take(trim(asked), LONGEST);
	const [tab, , kinds] = TABS.find((t) => t[0] === (OLD[tabName] ?? tabName)) ?? TABS[0];
	const [sort, , by] = SORTS.find((s) => s[0] === sortName) ?? SORTS[0];
	const page = Math.min(Math.max(wholeNumber(pageName) ?? 1, 1), 1_000_000);
	const f = await app.browse.page(app.ix, q, kinds, by, (page - 1) * PER_PAGE, PER_PAGE);
	const pages = Math.max(1, Math.ceil(f.total / PER_PAGE));

	/** view starts a link to another view of the page. */
	const view = (tab: string, page = 1) => {
		const asks = [sort !== SORTS[0][0] && `jarj=${query(sort)}`, tab && `lahde=${query(tab)}`, q && `q=${query(q)}`, page > 1 && `sivu=${page}`];
		const shown = asks.filter((a) => a).join("&amp;");
		return `<a href="/esimerkit${shown && `?${shown}`}"`;
	};
	const tabs = TABS.map(([name, title, kinds]) => {
		const n = (kinds.length ? kinds.map((k) => f.counts[k]) : f.counts).reduce((a, b) => a + b, 0);
		return `${view(name)} aria-current="${name === tab ? "page" : "false"}">${title} <span class="count">${spaced(n)}</span></a>`;
	});
	const sorts = SORTS.map(([name, title]) => `<option value="${name}"${name === sort ? " selected" : ""}>${title}</option>`);

	const [start, end] = q ? [app.pages.found[0] + esc(q) + app.pages.found[1], app.pages.found[2]] : app.pages.browse;
	let s = `${start}<section><h1>Esimerkit ja sanonnat</h1><form action="/esimerkit" method="get" role="search" class="filter">`;
	s += '<label for="browse-q" class="sr-only">Hae esimerkeistä</label> ';
	s += `<input id="browse-q" type="search" name="q" value="${esc(q)}" placeholder="Hae esimerkeistä" autocomplete="off" enterkeyhint="search"> `;
	if (tab) s += `<input type="hidden" name="lahde" value="${tab}"> `;
	s += '<label for="browse-sort" class="sr-only">Järjestys</label> <select id="browse-sort" name="jarj" data-submit>';
	s += `${sorts.join("")}</select> <button type="submit">Hae</button></form>`;
	s += '<p class="hint">Sana löytyy kaikissa taivutusmuodoissaan. Tarkka haku <code>"pitkin matkaa"</code>, sanan alku <code>kala*</code></p>';
	s += `<nav aria-label="Lähde" class="pills">${tabs.join("")}</nav>`;
	if (f.items.length) {
		s += `<p role="status" class="hint">${spaced(f.total)} tulosta, sivu ${spaced(page)}/${spaced(pages)}</p>`;
		s += `<ul class="finds">${f.items.map(find).join("")}</ul>`;
	} else s += NOTHING;
	if (pages > 1) {
		s += '<nav aria-label="Sivut" class="pager"><div>';
		if (page > 1) s += `${view(tab, Math.min(pages, page - 1))} rel="prev">← Edellinen</a>`;
		s += `</div><span>${spaced(page)} / ${spaced(pages)}</span><div>`;
		if (page < pages) s += `${view(tab, page + 1)} rel="next">Seuraava →</a>`;
		s += "</div></nav>";
	}
	return `${s}</section>${end}`;
}

function find(x: { text: string; gloss: string; en: string; source: string; url: string; original: string; lemma: string }): string {
	let s = `<li><p class="text">${bold(x.text)}</p>`;
	if (x.gloss) s += `<p class="gloss">${esc(x.gloss)}</p>`;
	else if (x.en) s += `<p class="gloss">englanniksi: <span lang="en">${esc(x.en)}</span></p>`;
	s += `<p class="by">${link(x.lemma)} ${x.url ? source(x.url, x.source) : `<span>${esc(x.source || "Wikisanakirja")}</span>`} `;
	if (x.original) s += `<span>Alkuperäinen: <i>${esc(x.original)}</i></span>`;
	return `${s}</p></li>`;
}

const sum = (parts: string[]) => `<p class="sum">${parts.map(esc).join("<span> + </span>")}</p>`;

function meanings(pieces: Piece[]): string {
	return pieces.map((p) => (p.means ? `<div><dt>${esc(p.text)}</dt><dd>${esc(p.means)}</dd></div>` : "")).join("");
}

/** compound shows the parts of a compound, the endings of the last one and what they mean. */
export function compound(ix: Index, defs: Defs, parts: Part[]): string {
	const head = parts.at(-1);
	if (!head) return "";
	const pieces = head.surface === norm(head.lemma) ? [] : (explain(ix, head.lemma, head.surface)[0] ?? []);
	const front = parts.slice(0, -1).map((p) => p.surface);
	const each = parts.map(({ lemma }) => {
		const def = defs.of(ix, lemma)?.text ?? "ei vielä määritelmää";
		return `<div><dt>${link(lemma)}</dt><dd>${esc(def)}</dd></div>`;
	});
	const shown = sum([...front, ...(pieces.length ? pieces.map((p) => p.text) : [head.surface])]);
	return `<section><h2>Yhdyssana</h2>${shown}<dl class="parts">${each.join("")}${meanings(pieces)}</dl></section>`;
}

function sayings(title: string, items: Saying[]): string {
	if (!items.length) return "";
	return `<h3>${title}</h3><ul>${items.map((i) => `<li><b>${esc(i.phrase)}</b> <small>${esc(i.gloss)}</small></li>`).join("")}</ul>`;
}

const NEW_TAB = '" target="_blank">';

export function alternatives(word: string, x: Suggestions): string {
	let s = `<h2>${esc(word)}</h2>`;
	for (const r of x.readings) {
		s += `<p>${link(r.lemma, NEW_TAB)} ${r.def && `– ${esc(r.def)}`}</p>`;
		const swaps = r.synonyms.flatMap(({ lemma, forms, register }) => {
			const small = register.length ? `<small>${esc(register.join(", "))}</small>` : "";
			return forms.map((f) => `<li><button type="button" title="${esc(lemma)}" data-form="${esc(f)}">${esc(f)} ${small}</button></li>`);
		});
		if (swaps.length) s += `<ul class="swaps">${swaps.join("")}</ul>`;
	}
	s += sayings("Sama sanontana", x.meant) + sayings("Sanontoja tästä sanasta", x.sayings);
	if (x.examples.length) {
		const from = (e: { url: string; source: string }) => (e.url ? source(e.url, e.source, NEW_TAB) : esc(e.source));
		s += `<h3>Esimerkkejä</h3><ul>${x.examples.map((e) => `<li>${bold(e.text)}<small>${from(e)}</small></li>`).join("")}</ul>`;
	}
	return x.readings.length || x.meant.length || x.sayings.length || x.examples.length ? s : s + NOTHING;
}
