/** Picks dated steps of a word's life: when it was first written, quotes from each time, and the words made of it. */

import type { Cognate, Origin, Text } from "./etym.ts";
import type { Ex } from "./examples.ts";
import { text } from "./files.ts";
import { first, key, type Wikt } from "./senses.ts";
import { isAlphabetic, lines, norm, order, runes } from "./text.ts";

/** TIMES are the years when each time starts. A timeline has a quote from each. */
const TIMES = [0, 1600, 1700, 1800, 1860, 1890, 1920, 1960, 2010];
/** NOW is the year of quotes from sites that are written all the time. */
const NOW = Infinity;
/** AGRICOLA is when the first books in Finnish came out. */
const AGRICOLA = 1543;
/** LEAST is how many steps are worth showing. Quotes alone must be more. */
const LEAST = 3;

interface Made {
	word: string;
	year: number;
	about: boolean;
}

export type What =
	/** root is how old the word is, as Article.depth. */
	| { kind: "root"; depth: number }
	| { kind: "loan"; from: Cognate }
	/** first is the first time in writing: who wrote it, and what the word means if there are others like it. */
	| { kind: "first"; by: Text[]; gloss: string }
	| { kind: "quote"; text: string; source: string; url: string }
	/** made are words made of this one. */
	| { kind: "made"; words: Made[] };

export interface Step {
	year: number;
	when: string;
	what: What;
}

/** step is one whose year is known, or only the decade. */
function step(year: number, about: boolean, what: What): Step {
	const when = year === 0 ? "alku" : year === NOW ? "nyt" : about ? `${year - (year % 10)}-luku` : `${year}`;
	return { year, when, what };
}

function stepOf(words: Made[]): Step {
	const [from, to] = [words[0], words[words.length - 1]];
	const out = step(from.year, from.about, { kind: "made", words });
	return from.year === to.year ? out : { ...out, when: `${from.year}–${to.year}` };
}

/** Books has the year that each book of Gutenberg was printed, by its number. */
export type Books = Map<string, number>;

export function books(): Books {
	return new Map(lines(text("books")).map((l) => l.split(" ")).map(([id, year]) => [id, Number(year)]));
}

const match = (s: string, r: RegExp) => {
	const m = r.exec(s);
	return m ? Number(m[1]) : undefined;
};

/** yearOf tells when an example was written, if it is known. */
export function yearOf(books: Books, { source, url }: Pick<Ex, "source" | "url">): number | undefined {
	if (/^(Wikipedia|Tatoeba)/.test(source)) return NOW;
	const after = (s: string) => match(source.includes(s) ? source.slice(source.indexOf(s) + s.length) : "", /^(\d{4})/);
	return (
		after("Raamattu ") ??
		after(" (") ??
		match(source, /^Eduskunnan täysistunto (?:[^ ]*\.)?(\d+)(?: |$)/) ??
		match(source, /^Finlex.*\/(\d+)$/) ??
		books.get(/^https:\/\/www\.gutenberg\.org\/ebooks\/(.*)/.exec(url)?.[1] ?? "")
	);
}

/** number finds a year in a text. */
function number(s: string): number | undefined {
	return s
		.match(/\d+/g)
		?.filter((n) => n.length === 4)
		.map(Number)
		.find((y) => y >= 1400 && y < 2030);
}

/** dated gives the year of a first mention, and if it is only about right. */
function dated(first: Text[], since = ""): [number, boolean] | undefined {
	const s = first.map((x) => x.t).join("");
	const year = number(s);
	if (year) return [year, false];
	if (s.includes("Agricola")) return [AGRICOLA, true];
	const about = number(since.slice(0, 4));
	return about ? [about, true] : undefined;
}

/** bold marks a word, but not the punctuation around it. */
function bold(w: string): string {
	return w.replace(/[\p{Alphabetic}\p{N}](.*[\p{Alphabetic}\p{N}])?/su, "**$&**");
}

const boldAt = (words: string[], at: number) => words.map((w, i) => (i === at ? bold(w) : w)).join(" ");

/** marked bolds the word in an original that is bold in the modern text. */
export function marked(x: Pick<Ex, "text" | "original">): string {
	const [now, old] = [x.text.split(" "), x.original.split(" ")];
	const at = now.findIndex((w) => w.includes("**"));
	return at >= 0 && old.length === now.length ? boldAt(old, at) : x.original || x.text;
}

const SOUNDS = [
	["x", "ks"],
	["tz", "ts"],
	["z", "ts"],
	["ch", "k"],
	["dh", "t"],
	["gh", "k"],
	["w", "v"],
	["c", "k"],
	["q", "k"],
];
const LETTERS: Record<string, string> = { b: "p", d: "t", g: "k", j: "i", y: "i", ä: "a", ö: "o" };

/** sound writes a word so that old and new spellings of it are alike. */
function sound(w: string): string {
	const s = SOUNDS.reduce((s, [from, to]) => s.replaceAll(from, to), w.toLowerCase());
	let out = "";
	for (const c of s) {
		const same = LETTERS[c] ?? c;
		if (isAlphabetic(c) && !out.endsWith(same)) out += same;
	}
	return out;
}

/** found bolds the word of an old text that sounds the most like lemma. */
export function found(text: string, lemma: string): string {
	const own = sound(lemma);
	const alike = (w: string) => {
		const s = sound(w);
		let n = 0;
		while (n < s.length && s[n] === own[n]) n++;
		return n;
	};
	const words = text.split(" ");
	const all = words.map(alike);
	const most = Math.max(...all);
	return most >= Math.min(3, runes(own)) ? boldAt(words, all.indexOf(most)) : text;
}

/** old gives the quotes that the dictionary of old Finnish has of a word. */
function old(ws: Wikt[], lemma: string): Step[] {
	const out: Step[] = [];
	for (const x of ws.filter((w) => w.source === "vks").flatMap((w) => w.senses.flatMap((s) => s.examples))) {
		const at = x.source.lastIndexOf(" (");
		if (at < 0) continue;
		const source = x.source.slice(0, at);
		const year = number(source);
		const when = year ?? number(x.source.slice(at + 2));
		if (when) out.push(step(when, !year, { kind: "quote", text: found(x.text, lemma), source, url: "" }));
	}
	return out;
}

/** firsts are the first mentions of a word, and the words made of it. */
function firsts(origins: Origin[], lemma: string): [Step[], Made[]] {
	const out: Step[] = [];
	const made: Made[] = [];
	const key = norm(lemma);
	for (const { via, gloss, article: a } of origins) {
		let own: { first: Text[]; since?: string } | undefined = a;
		if (via) own = a.derived.find((d) => norm(d.word) === key);
		else {
			for (const d of a.derived) {
				const when = dated(d.first, d.since);
				if (when && norm(d.word) !== key) made.push({ word: d.word, year: when[0], about: when[1] });
			}
		}
		const when = own && dated(own.first, own.since);
		if (when) out.push(step(...when, { kind: "first", by: own!.first, gloss: origins.length > 1 ? gloss : "" }));
	}
	made.sort((a, b) => a.year - b.year || order(a.word, b.word));
	return [out, made.filter((m, i) => m.word !== made[i - 1]?.word)];
}

function root(origins: Origin[]): What | undefined {
	const a = origins.find((o) => !o.via)?.article;
	if (!a) return;
	if (a.depth >= 0) return { kind: "root", depth: a.depth };
	const from = a.chain[a.chain.length - 1];
	if (from) return { kind: "loan", from: { ...from, lang: from.lang.replace(/^(nyky)+/, "") } };
}

/** others are the definitions of a word in other classes than its first one: "aika" is a noun, but in "aika hyvin" it is not. */
export function others(ws: Wikt[]): Set<string> {
	const main = ws.find((w) => first([w]))?.pos;
	return new Set(ws.filter((w) => w.pos !== main).flatMap((w) => w.senses.map((s) => key(s.text))));
}

/** isCut is true if the word is only the start of another, as in "tammi- ja helmikuu". */
export function isCut(x: Pick<Ex, "text">): boolean {
	return /\*\*[-–—]/.test(x.text);
}

const time = (year: number) => TIMES.findLastIndex((t) => year >= t);

/** steps are the timeline of a word, or nothing if little is known of it. */
export function steps(books: Books, lemma: string, origins: Origin[], ws: Wikt[], all: Ex[]): Step[] {
	// What old books have in place of an abbreviation is some name.
	if (/^\p{Uppercase}*$/u.test(lemma)) return [];
	const [out, made] = firsts(origins, lemma);
	const known = Number(made.length > 0 || out.length > 0);
	const start = out.length ? Math.min(...out.map((s) => s.year)) : 0;
	const other = others(ws);
	const quotes = old(ws, lemma).map((step) => ({ step, unsure: 0 }));
	for (const x of all) {
		const year = other.has(x.sense) || isCut(x) ? undefined : yearOf(books, x);
		if (year === undefined) continue;
		quotes.push({ step: step(year, false, { kind: "quote", text: marked(x), source: x.source, url: x.url }), unsure: Number(!x.sense) });
	}
	const far = ({ what }: Step) => (what.kind === "quote" ? Math.abs(runes(what.text) - 80) : 0);
	const seen = new Set<number>();
	// A quote older than the first mention has some other word.
	for (const { step } of quotes
		.filter((q) => q.step.year >= start)
		.sort((a, b) => time(a.step.year) - time(b.step.year) || a.unsure - b.unsure || far(a.step) - far(b.step))) {
		const t = time(step.year);
		if (!seen.has(t)) out.push(step);
		seen.add(t);
	}
	const from = root(origins);
	if (from) out.push(step(0, false, from));
	if (out.length + Math.min(1, made.length) + known <= LEAST) return [];
	out.sort((a, b) => (a.year === b.year ? 0 : a.year - b.year));
	const steps: Step[] = [];
	let at = 0;
	for (const s of [...out, undefined]) {
		const from = at;
		while (at < made.length && made[at].year < (s?.year ?? NOW)) at++;
		if (at > from) steps.push(stepOf(made.slice(from, at)));
		if (s) steps.push(s);
	}
	return steps;
}
