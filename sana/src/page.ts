/** Writes the page of a word. */

import { compound as compoundParts } from "../../engine/src/pages.ts";
import { Defs } from "../../engine/src/words.ts";
import { bare, type Concept } from "./concepts.ts";
import { KOTUS, SURU, VKS, WIKT, YSO, type Dict, indexOf, type Index, type Rec, type Spec } from "./engine.ts";
import type { English } from "./english.ts";
import { Etym, type Article, type Cognate, type Origin, type Text } from "./etym.ts";
import { Examples, type Ex, type Rows } from "./examples.ts";
import { onWord, type Lines, type Shared } from "./files.ts";
import { bold, esc, link, path, posNames, source, word } from "../../engine/src/out.ts";
import { Rhymes, type Group } from "./rhymes.ts";
import { Senses, first, key, type Idiom, type Sense, type Wikt } from "./senses.ts";
import type { Pair, Swedish } from "./swedish.ts";
import { synonymsOf, type Synonyms } from "./synonyms.ts";
import { of as syllablesOf } from "./syllables.ts";
import { panels, type Panel, type Table } from "./tables.ts";
import { books, steps, type Step } from "./timeline.ts";
import { norm, short, unique } from "./text.ts";

const STAR = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.2 6-5.5-3-5.5 3 1.2-6-4.5-4.2 6.1-.8z"></path></svg>`;
const LABELS = ["vanhentunut", "vanhahtava", "murteellinen", "arkinen", "slangia", "harvinainen", "runollinen"];
const LAYERS = ["itämerensuomi", "saame", "mordva, mari", "permiläiset", "ugrilaiset", "samojedi"];
const DEPTHS = [
	"Itämerensuomalainen sana",
	"Suomalais-saamelainen sana",
	"Suomalais-volgalainen sana",
	"Suomalais-permiläinen sana",
	"Suomalais-ugrilainen sana",
	"Uralilainen sana, suomen vanhimpia",
];
/** CODE is how much of the key of a meaning its links have. */
const CODE = 4;
const CC_BY = `, Kotimaisten kielten keskus, <a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a>`;

/** Page is what differs from word to word, as HTML. */
export interface Page {
	description: string;
	word: string;
	path: string;
	main: string;
}

const all = <T>(items: readonly T[], f: (x: T, i: number) => string): string => items.map(f).join("");

const chip = (text: string) => `<span class="chip">${esc(text)}</span> `;
const linked = (word: string) => `${link(word)} `;

function types(specs: Spec[]): string {
	return specs
		.filter((s) => s.tn)
		.map((s) => `${s.tn}${s.av && `*${s.av}`}`)
		.join(", ");
}

/** more puts what does not fit in the first n items behind a button. start and end go around it. */
function more<T>(items: readonly T[], n: number, label: string, f: (x: T) => string, [start, end] = ["", ""]): string {
	if (items.length <= n) return "";
	return `<details><summary>${label} <span>${items.length - n}</span></summary>${start}${all(items.slice(n), f)}${end}</details>`;
}

const quote = (text: string, from?: string | null) => `<blockquote><p>${bold(text)}</p>${from ? `<cite>${esc(from)}</cite>` : ""}</blockquote>`;

function example(x: Ex): string {
	const from = x.url ? source(x.url, x.source) : esc(x.source);
	const original = x.original && `<span>Alkuperäinen: ${esc(x.original)}</span>`;
	return `<blockquote><p>${bold(x.text)}</p><cite>${from} ${original}</cite></blockquote>`;
}

function examples(items: Ex[]): string {
	const FIRST = 3;
	return all(items.slice(0, FIRST), example) + more(items, FIRST, "Lisää esimerkkejä", example, [" ", ""]);
}

function table(t: Table, hasCaption: boolean): string {
	const caption = hasCaption && t.title ? `<h4>${t.title}</h4>` : "";
	const cols = all(t.cols, (c) => `<th scope="col">${c}</th>`);
	const head = t.cols[0] ? `<thead><tr><th scope="col"><span class="sr-only">Muoto</span></th>${cols}</tr></thead> ` : "";
	const rows = all(t.rows, ([label, cells]) => `<tr><th scope="row">${label}</th>${all(cells, (c) => `<td>${esc(c)}</td>`)}</tr>`);
	const label = t.title || "Taivutusmuodot";
	return `${caption}<div class="infl" role="region" aria-label="${label}"><table>${head}<tbody>${rows}</tbody></table></div>`;
}

function tabs(entry: number, panels: Panel[]): string {
	const isMany = panels.length > 1;
	const button = (p: Panel, i: number) =>
		`<button id="tab-${entry}-${i}" type="button" role="tab" aria-selected="${i === 0}" aria-controls="panel-${entry}-${i}" ` +
		`tabindex="${i === 0 ? 0 : -1}">${p.label}</button>`;
	const panel = (p: Panel, i: number) =>
		`<div id="panel-${entry}-${i}" role="tabpanel" aria-label="${p.label}"${i === 0 ? "" : " hidden"}>` +
		`${isMany ? `<h4 class="sr-only">${p.label}</h4>` : ""}${all(p.tables, (t) => table(t, p.tables.length > 1))}</div>`;
	const list = isMany ? `<div role="tablist" aria-label="Taivutusmuodot" class="pills">${all(panels, button)}</div>` : "";
	return `<div class="tabs">${list}${all(panels, panel)}</div>`;
}

function idiom(i: Idiom): string {
	let gloss = "";
	if (i.gloss) gloss = `<p class="gloss">${esc(i.gloss)}</p>`;
	else if (i.en) gloss = `<p class="gloss">englanniksi: <span lang="en">${esc(i.en)}</span></p>`;
	return `<li><p class="phrase">${esc(i.phrase)}</p>${gloss}${all(i.examples, (x) => quote(x.text, x.source))}</li>`;
}

const IDIOMS: [string, string] = [`<ul class="idioms">`, "</ul>"];

/** sense writes a definition with its examples, whose keys it adds to shown. */
function sense(x: Sense, own: Ex[], shown: Set<string>): string {
	if (x.kind === "deriv") return `<li><p>${esc(x.tpl ?? "")}: ${link(x.base ?? "")}</p></li>`;
	if (x.kind !== "def") return "";
	const code = key(x.text);
	const id = code.slice(0, CODE);
	const isNew = x.text && ![...shown].some((k) => k.startsWith(id));
	shown.add(code);
	const note = x.note ? `: ${esc(x.note)}` : "";
	const figurative = x.figurative ? `<span class="chip">kuvaannollinen ${note}</span> ` : "";
	const scope = x.scope === null || x.scope === undefined ? [] : [x.scope];
	return (
		`<li${x.sub ? " data-sub" : ""}${isNew ? ` id="m-${id}"` : ""}><p>${all(x.register, chip)}${figurative}${all([...scope, ...x.domain], chip)}` +
		`<span itemprop="description">${esc(x.text)}</span></p>${all(x.examples, (x) => quote(x.text, x.source))}` +
		`${examples(own.filter((x) => x.sense === code))}</li>`
	);
}

const OLD: Record<string, string> = {
	sms: `https://kaino.kotus.fi/sms/">Suomen murteiden sanakirja`,
	vks: `https://kaino.kotus.fi/vks/">Vanhan kirjasuomen sanakirja`,
};

function credit({ source, word }: Wikt): string {
	const old = OLD[source ?? ""];
	if (old) return `${old}</a>: ${esc(word)}${CC_BY} (lyhennetty)`;
	return (
		`https://fi.wiktionary.org/wiki/${path(word)}">Wikisanakirja: ${esc(word)}</a> ` +
		`(<a href="https://fi.wiktionary.org/w/index.php?title=${path(word)}&amp;action=history">tekijät</a>), ` +
		`<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fi">CC BY-SA 4.0</a>`
	);
}

function wikt(x: Wikt, own: Ex[], shown: Set<string>): string {
	const FIRST = 8;
	let s = `<ol>${all(x.senses, (x) => sense(x, own, shown))}</ol>`;
	if (x.idioms.length) {
		const rest = more(x.idioms, FIRST, "Lisää sanontoja", idiom, IDIOMS);
		s += `<h3>Sanontoja</h3>${IDIOMS[0]}${all(x.idioms.slice(0, FIRST), idiom)}</ul>${rest && `${rest} `}`;
	}
	if (x.quotes?.length) s += `<h3>Lainauksia</h3>${all(x.quotes, (q) => quote(q.text, q.source))}`;
	if (x.related.length) {
		const kinds = all(x.related, ([kind, words]) => `<div><dt>${esc(kind)}</dt><dd>${all(words, linked)}</dd></div>`);
		s += `<h3>Samaan aihepiiriin</h3><dl class="words">${kinds}</dl>`;
	}
	return `${s}<p class="source">Lähde: <a href="${credit(x)}</p>`;
}

function span(x: Text): string {
	if (x.k === "lang") return `<span class="lang" title="${esc(x.title ?? "")}">${esc(x.t)}</span>`;
	if (x.k === "word") return `<i>${esc(x.t)}</i>`;
	if (x.k === "sv") return `<b lang="sv">${esc(x.t)}</b>`;
	if (x.title) return `<abbr title="${esc(x.title)}">${esc(x.t)}</abbr>`;
	return x.k === "gloss" ? `’${esc(x.t)}’` : esc(x.t);
}

const spans = (v: Text[]) => all(v, span);

function cognate(c: Cognate): string {
	const words = c.words.map(({ w, g }) => `<i>${esc(w)}</i>${g && ` <span class="g">’${esc(g)}’</span>`}`).join(", ");
	return `<span class="cog"><span class="lang" title="${esc(c.full)}">${esc(c.lang)}${c.doubt ? "?" : ""}</span> ${words}</span>`;
}

function cognates(v: Cognate[]): string {
	const first = v.length > 8 ? 6 : v.length;
	return `<span class="row">${all(v.slice(0, first), cognate)}</span> ${more(v, first, "Lisää", cognate, [` <span class="row">`, "</span>"])}`;
}

const fact = (name: string, value: string, kind = "") => `<div><dt>${name}</dt><dd${kind && ` class="${kind}"`}>${value}</dd></div>`;

function headword({ via, article: a }: Origin, isMany: boolean): string {
	const head = via ? `<span class="via">sanasta</span> ${link(via)}` : esc(a.head);
	return a.hom > 0 && isMany ? `${head}<sup>${a.hom}</sup>` : head;
}

function chain(a: Article): string {
	const from = all(a.chain, (c) => `${cognate(c)}<span class="arrow" aria-label="josta">→</span> `);
	return fact("Lähtökohta", `${from}<span class="cog"><span class="lang">suomi</span> <i>${esc(a.head)}</i></span>`, "row chain");
}

function derived(a: Article, lemma: string): string {
	const one = ({ word, first, since, note }: Article["derived"][0]) => {
		const own = word === lemma ? `<b>${esc(word)}</b> ` : linked(word);
		const when = first.length ? spans(first) : esc(since ?? "");
		const told = note.length ? `<span class="g">${spans(note)}</span>` : "";
		return `<span class="cog">${own}${when || first.length ? `<span class="g">${when}</span> ` : ""}${told}</span>`;
	};
	return fact("Johdokset", all(a.derived, one), "row");
}

function layers({ depth, doubt }: Article): string {
	const names = all(LAYERS, (l, i) => `<span class="${i <= depth ? "on" : ""}">${l}</span>`);
	const caption = `${DEPTHS[depth]}${doubt ? ", epävarma" : ""}`;
	return `<span class="layers" aria-hidden="true">${names}</span> <span class="caption">${caption}</span>`;
}

function facts(a: Article, lemma: string): string {
	return [
		a.depth >= 0 && fact("Sukukielissä", layers(a)),
		a.chain.length && chain(a),
		a.first.length ? fact("Varhaisin tieto", spans(a.first)) : a.since && fact("Käytössä", esc(a.since)),
		a.spread.length && fact("Murteissa", spans(a.spread)),
		a.derived.length && derived(a, lemma),
		a.near.length && fact("Lähisukukielet", cognates(a.near)),
		a.far.length && fact("Kaukaisemmat sukukielet", cognates(a.far)),
	]
		.filter((s) => s)
		.join("");
}

function origin(o: Origin, isMany: boolean, lemma: string): string {
	const a = o.article;
	const gloss = !o.via && o.gloss ? `<small>${esc(o.gloss)}</small>` : "";
	const head = isMany || o.via ? `<h3>${headword(o, isMany)}${gloss}</h3>` : "";
	const kind = a.kind && `<span class="chip">${esc(a.kind)}${a.doubt ? "?" : ""}</span> `;
	const slang = a.book === "SSES" ? `<span class="chip">slangi</span>` : "";
	const note = (n: Article["notes"][0]) =>
		`<p class="story"><span class="chip">uudempi tieto${n.source && ", "}${esc(n.source)}</span>  ${spans(n.text)}</p>`;
	return (
		`<div class="origin">${head}${kind || slang ? `<p>${kind}${slang}</p>` : ""}<dl>${facts(a, lemma)}</dl>` +
		`${all(a.story, (p) => `<p class="story">${spans(p)}</p>`)}${all(a.notes, note)}` +
		`<p class="source">Lähde: ${source(a.url, `Suomen etymologinen sanakirja: ${a.head}`)}${a.credit ? ` (${esc(a.credit)})` : ""}` +
		`${CC_BY} (muotoiltu)</p></div>`
	);
}

const pair = (x: Pair) => `<li><p class="phrase">${spans(x.fi)}</p><p>${spans(x.sv)}</p></li>`;

function swedish(a: Swedish): string {
	const FIRST = 3;
	const sense = ({ text, examples }: Swedish["senses"][0]) => {
		const some = examples.length ? `${IDIOMS[0]}${all(examples.slice(0, FIRST), pair)}</ul>` : "";
		return `<li>${text.length ? `<p>${spans(text)}</p>` : ""}${some}${more(examples, FIRST, "Lisää esimerkkejä", pair, IDIOMS)}</li>`;
	};
	const senses = a.senses.length ? `<ol>${all(a.senses, sense)}</ol>` : "";
	const see = a.see.length ? `<p>Katso ${a.senses.length ? "myös " : ""}${all(a.see, linked)}</p>` : "";
	const url = `https://kaino.kotus.fi/suomi-ruotsi/?p=article&suru_id=${a.id}`;
	const from = source(url, `Suomi–ruotsi-suursanakirja: ${a.words.join(", ")}`);
	return `<div class="origin swedish">${senses}${see}<p class="source">Lähde: ${from}${CC_BY} (muotoiltu)</p></div>`;
}

function english(a: English): string {
	const FIRST = 3;
	const one = ([fi, en]: [string, string]) => `<li><p class="phrase">${esc(fi)}</p><p lang="en">${esc(en)}</p></li>`;
	const sense = ({ text, sub, examples = [] }: English["senses"][0]) => {
		const some = examples.length ? `${IDIOMS[0]}${all(examples.slice(0, FIRST), one)}</ul>` : "";
		return `<li${sub ? " data-sub" : ""}><p lang="en">${esc(text)}</p>${some}${more(examples, FIRST, "Lisää esimerkkejä", one, IDIOMS)}</li>`;
	};
	return `${a.pos && `<h3>${esc(a.pos)}</h3>`}<ol class="swedish">${all(a.senses, sense)}</ol>`;
}

function englishCredit(lemma: string): string {
	const wiki = "https://en.wiktionary.org";
	return (
		`<p class="source">Lähde: <a href="${wiki}/wiki/${path(lemma)}#Finnish">Englanninkielinen Wikisanakirja: ${esc(lemma)}</a> ` +
		`(<a href="${wiki}/w/index.php?title=${path(lemma)}&amp;action=history">tekijät</a>), ` +
		`<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fi">CC BY-SA 4.0</a></p>`
	);
}

const WORDNET =
	`<p class="source">Lähde: <a href="https://www.kielipankki.fi/corpora/finnwordnet/">FinnWordNet</a>, Helsingin yliopisto, ` +
	`<a href="https://creativecommons.org/licenses/by/3.0/deed.fi">CC BY 3.0</a>; ryhmät ja englanninkieliset sanat: ` +
	`<a href="/tietoa#wordnet">Princeton WordNet 3.0</a></p>`;

function told({ year, what }: Step): string {
	switch (what.kind) {
		case "root":
			return `<p>${DEPTHS[what.depth]}</p>`;
		case "loan":
			return `<p>Lainattu: ${cognate(what.from)}</p>`;
		case "first": {
			const by = what.by.map((b) => ({ ...b, t: b.t.replaceAll(`${year}`, "").replace(/^[ .]+|[ .]+$/g, "") })).filter((b) => b.t);
			const gloss = what.gloss && ` <span class="g">’${esc(what.gloss)}’</span>`;
			return `<p>Varhaisin tieto${gloss}${by.length ? `: ${spans(by)}` : ""}</p>`;
		}
		case "quote":
			return `<p>${bold(what.text)}</p><cite>${what.url ? source(what.url, what.source) : esc(what.source)}</cite>`;
		case "made": {
			const isMany = what.words.length > 1;
			const one = (w: { word: string; year: number }) =>
				`<span>${link(w.word)}${isMany ? ` <span class="g">${w.year}</span>` : ""}</span> `;
			return `<p class="row">${all(what.words, one)}</p><cite>${isMany ? "Siitä syntyneitä sanoja" : "Siitä syntynyt sana"}</cite>`;
		}
	}
}

function timeline(steps: Step[]): string {
	if (!steps.length) return "";
	const step = (x: Step) => `<li><p class="when">${esc(x.when)}</p><div>${told(x)}</div></li>`;
	return `<section id="aikajana"><h2>Aikajana</h2><ol class="timeline">${all(steps, step)}</ol></section>`;
}

function rhymes(groups: Group[]): string {
	const FIRST = 24;
	if (!groups.length) return "";
	const one = ({ syllables: n, words }: Group) =>
		fact(`${n} ${n === 1 ? "tavu" : "tavua"}`, all(words.slice(0, FIRST), linked) + more(words, FIRST, "Lisää riimejä", linked));
	return `<section id="riimit"><h2>Riimit</h2><dl class="words">${all(groups, one)}</dl></section>`;
}

/** foundIn tells which dictionary a word is from, unless the word list. */
function foundIn({ source }: Rec): [string, string] | undefined {
	if (source === KOTUS) return;
	if (source === WIKT) return ["https://en.wiktionary.org", "englanninkielisestä Wikisanakirjasta"];
	if (source === VKS) return ["https://kaino.kotus.fi/vks/", "Vanhan kirjasuomen sanakirjasta"];
	if (source === SURU) return ["https://kaino.kotus.fi/suomi-ruotsi/", "Suomi–ruotsi-suursanakirjasta"];
	if (source === YSO) return ["https://finto.fi/yso/fi/", "Yleisestä suomalaisesta ontologiasta"];
	return ["https://kaino.kotus.fi/sms/", "Suomen murteiden sanakirjasta"];
}

function heading(r: Rec): string {
	const type = types(r.specs);
	const from = foundIn(r);
	const labels = all(
		LABELS.filter((_, i) => (r.labels >> i) & 1),
		chip,
	);
	const origin = from ? `<span class="chip">hakusana <a href="${from[0]}">${from[1]}</a></span>` : "";
	return (
		`<h2>${posNames(r.pos) || "sana"} ${type && `<small>taivutus ${type}</small>`}</h2>` +
		`${r.labels || from ? `<p>${labels}${origin}</p>` : ""}`
	);
}

/** Sources are the files that the pages are made of. */
export interface Sources {
	dict: Dict;
	senses: Shared;
	ex: Rows;
	rhymes: Rhymes;
	etym: Shared;
	swedish: Lines;
	english: Lines;
	synonyms: Lines;
	concepts: Lines;
	defs: Shared;
}

/** Book is all that the pages are made of. */
export class Book {
	private ix: Index;
	private senses: Senses;
	private ex: Examples;
	private rhymes: Rhymes;
	private etym: Etym;
	private x: Sources;
	private books = books();
	private defs: Defs;

	constructor(x: Sources) {
		this.x = x;
		this.ix = indexOf(x.dict);
		this.senses = new Senses(x.senses);
		this.ex = new Examples(x.ex);
		this.rhymes = Rhymes.from(x.rhymes);
		this.etym = new Etym(x.etym);
		this.defs = new Defs(new Uint8Array(x.defs));
	}

	/** page is none for a prefix, which can't be looked up. key is the word as norm gives it. */
	page(key: string): Page | undefined {
		const { ix } = this;
		const ids = ix.byLemma(key);
		if (!ids.length) return;
		const { lemma } = ix.rec(ids[0]);
		const entries = ids.map((id) => ({ id, r: ix.rec(id), ws: this.senses.of(id) }));
		const ws = entries.flatMap((e) => e.ws);
		const def = first(ws);
		const own = this.ex.of(lemma);
		const compound = ids.find((id) => ix.parts(id).length);
		const origins = this.origins(lemma, ids);
		const life = steps(this.books, lemma, origins, ws, own);
		const syllables = syllablesOf(ix, ids[0]);

		const written = onWord<English>(this.x.english, key);
		// "Kuusi" is a surname, but "kuusi" is not.
		const alike = written.filter((e) => e.word === lemma);
		const inEnglish = alike.length ? alike : written;

		let main = `<article class="word">${header(lemma, syllables?.parts ?? [], inEnglish, life.length > 0)}`;
		const hasParts = compound !== undefined && !ws.length;
		if (hasParts) main += compoundParts(ix, this.defs, ix.parts(compound));
		const shown = new Set<string>();
		entries.forEach(({ r, ws }, i) => {
			main += `<section>${heading(r)}`;
			if (!ws.length && !hasParts) main += "<p>Ei vielä määritelmää.</p>";
			main += all(ws, (w) => wikt(w, own, shown));
			const rest = i === entries.length - 1 ? own.filter((x) => !shown.has(x.sense)) : [];
			if (rest.length) main += `<h3>Muita esimerkkejä</h3>${examples(rest)}`;
			const tables = panels(r);
			main += `<h3>Taivutus</h3>${tables.length ? tabs(i, tables) : "<p>Taivutustaulukkoa ei ole vielä.</p>"}</section>`;
		});
		main += this.alike(lemma, entries.reduce((pos, { r }) => pos | (r.pos || ~0), 0));
		if (inEnglish.length) main += `<section id="englanti"><h2>Englanniksi</h2>${all(inEnglish, english)}${englishCredit(inEnglish[0].word)}</section>`;
		const articles = onWord<Swedish>(this.x.swedish, key);
		if (articles.length) main += `<section id="ruotsi"><h2>Ruotsiksi</h2>${all(articles, swedish)}</section>`;
		main += this.about(key, !inEnglish.length, !articles.length);
		main += timeline(life);
		const isMany = origins.length > 1;
		if (origins.length) main += `<section id="alkupera"><h2>Alkuperä</h2>${all(origins, (o) => origin(o, isMany, lemma))}</section>`;
		if (syllables) main += rhymes(this.rhymes.of(syllables));
		return {
			description: `${esc(lemma)}: ${esc(def ? short(def.text, 140) : "merkitys, taivutus, esimerkit ja riimit")}`,
			word: esc(lemma),
			path: word(lemma),
			main: `${main}</article>`,
		};
	}

	/** known links a word to its page, or to that of the word it is a form of, if there is one. */
	private known(text: string): string {
		const [id] = [...this.ix.byLemma(text), ...this.ix.lookup(text)];
		return id === undefined ? `<span>${esc(text)}</span> ` : `<a href="${word(this.ix.rec(id).lemma)}">${esc(text)}</a> `;
	}

	/** alike has the synonyms of a word. */
	private alike(lemma: string, pos: number): string {
		const FIRST = 6;
		const groups = synonymsOf(lemma, pos, onWord<Synonyms>(this.x.synonyms, norm(lemma)));
		if (!groups.length) return "";
		const one = (s: Synonyms) => `<div><dt lang="en">${esc(s.en.slice(0, 2).join(", "))}</dt><dd>${all(s.words, (w) => this.known(w))}</dd></div>`;
		const list: [string, string] = [`<dl class="words">`, "</dl>"];
		const rest = more(groups, FIRST, "Lisää synonyymejä", one, list);
		return `<section id="synonyymit"><h2>Synonyymit</h2>${list[0]}${all(groups.slice(0, FIRST), one)}</dl>${rest}${WORDNET}</section>`;
	}

	/** about has the concepts a word names, and their English and Swedish if those are asked for. */
	private about(key: string, needsEnglish: boolean, needsSwedish: boolean): string {
		const FIRST = 24;
		// Those that the word is the first name of come first.
		const isOwn = (c: Concept) => norm(bare(c.name)) === key;
		const concepts = onWord<Concept>(this.x.concepts, key).sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)));
		const one = (name: string) => this.known(bare(name)).trimEnd() + (bare(name) === name ? " " : `<span class="g">${esc(name.slice(bare(name).length + 1))}</span> `);
		const names = (label: string, v: string[] = []) => (v.length ? fact(label, all(v.slice(0, FIRST), one) + more(v, FIRST, "Lisää", one)) : "");
		const plain = (label: string, lang: string, v: string[] = []) => (v.length ? fact(label, `<span lang="${lang}">${esc(v.join(", "))}</span>`) : "");
		const parts = concepts.map((c) => {
			const facts = [
				c.text ? fact("Määritelmä", esc(c.text)) : "",
				names("Yläkäsitteet", c.wider),
				names("Alakäsitteet", c.narrower),
				names("Liittyvät käsitteet", c.related),
				needsEnglish ? plain("Englanniksi", "en", c.en) : "",
				needsSwedish ? plain("Ruotsiksi", "sv", c.sv) : "",
			].join("");
			if (!facts) return "";
			const head = concepts.length > 1 || norm(c.name) !== key ? `<h3>${isOwn(c) ? esc(c.name) : one(c.name)}</h3>` : "";
			const from = source(`https://finto.fi/yso/fi/page/${c.id}`, `Yleinen suomalainen ontologia: ${c.name}`);
			const by = `Kansalliskirjasto, <a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a>`;
			return `<div class="origin">${head}<dl class="words">${facts}</dl><p class="source">Lähde: ${from}, ${by}</p></div>`;
		});
		const main = parts.join("");
		return main && `<section id="kasitteet"><h2>Käsitteet</h2>${main}</section>`;
	}

	/** origins are those of the word, or else of the last part of a compound. */
	private origins(lemma: string, ids: number[]): Origin[] {
		const own = this.etym.of(lemma);
		const last = ids.map((id) => this.ix.parts(id)).find((p) => p.length > 1);
		if (own.length || !last) return own;
		const { lemma: end } = last[last.length - 1];
		return this.etym.of(end).map((o) => ({ ...o, via: o.via || end }));
	}
}

function header(lemma: string, syllables: string[], english: English[], hasLife: boolean): string {
	const w = esc(lemma);
	const said = unique(english.flatMap((e) => e.ipa ?? []));
	const cut = esc(syllables.join("·").replaceAll("-·", "-").replaceAll(" ·", " "));
	return (
		`<header class="top"><div class="title"><h1>${w}</h1><button type="button" class="star" data-save="${w}" aria-pressed="false" ` +
		`aria-label="Tallenna ${w}" title="Tallenna" hidden>${STAR}</button></div><p class="meta">` +
		`${syllables.length > 1 ? `<span><span class="sr-only">Tavutus: </span>${cut}</span>` : ""}` +
		all(said, (s) => `<span lang="fi-fonipa"><span class="sr-only">Ääntäminen: </span>${esc(s)}</span>`) +
		`<a href="/esimerkit?q=${path(lemma)}">Kaikki esimerkit</a>${hasLife ? `<a href="#aikajana">Aikajana</a>` : ""}</p></header>`
	);
}
