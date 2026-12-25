/** What the games are drawn from. */

import { BOOK, LAW, PARLIAMENT, PROVERB, TATOEBA, WIKIPEDIA, kindOf, plain } from "../browse.ts";
import { each, spans, type Span } from "../each.ts";
import { indexOf, type Index, KOTUS, type Dict } from "../engine.ts";
import { Examples, type Ex, type Rows } from "../examples.ts";
import { Digest, digest, share, type Shared } from "../files.ts";
import type { Senses, Wikt } from "../senses.ts";
import type { Modern } from "../stats.ts";
import { add, allLower, distinct, norm, order, partition, pieces, runes, sorted, strip, take, tokens, trimHyphens, unique } from "../text.ts";
import { isSlot } from "../words.ts";
import { isGrim, isWhole, mix, sortBy } from "./draw.ts";
import { doubt, potential } from "./potential.ts";

/** A word this many times in the examples is one that everyone knows. */
const COMMON = 150;
/** A word this many times in the examples is one that most know. */
export const KNOWN = 15;
/** PARTS is how many compounds a shared part is asked with. */
export const PARTS = 4;

/** Word is a word of today's Finnish. */
export interface Word {
	lemma: string;
	pos: number;
	/** n is how many times the examples have it, in any form. */
	n: number;
	meaning?: string;
	synonyms: string[];
}

/** Any is a word that a hive takes. */
export interface Any {
	word: string;
	letters: number;
	known: boolean;
}

/** Quote is of an example. */
export interface Quote extends Pick<Ex, "lemma" | "source" | "url"> {
	text: string;
	kind: number;
}

/** Doubt is a sentence and the ways to say it in the potential mood. */
export interface Doubt {
	text: string;
	said: string[];
	source: string;
	url: string;
}

export interface Saying {
	phrase: string;
	gloss: string;
	proverb: boolean;
}

/** Compound is a part that many compounds share, and their other parts. */
export interface Compound {
	part: string;
	first: boolean;
	rest: string[];
}

/** Lists are what a thread needs for the pools. */
interface Lists {
	words: Word[];
	all: Any[];
	quotes: Quote[];
	/** gaps have the text with stars, to know which word to leave out. */
	gaps: Quote[];
	doubts: Doubt[];
	sayings: Saying[];
	compounds: Compound[];
	/** pairs has the digests of every two words that stand side by side in the examples, in order. */
	pairs: Float64Array;
	/** seen has every word of the examples, in order, and ends tells where each ends. */
	seen: Shared;
	ends: Uint32Array;
}

const LETTERS = "abcdefghijklmnopqrstuvwxyzåäö";

/** letterSet has a bit for each letter of a word, and the highest one for any that Finnish does not have. */
export function letterSet(w: string): number {
	let set = 0;
	for (const c of w) {
		const at = LETTERS.indexOf(c);
		set |= 1 << (at < 0 ? 31 : at);
	}
	return set >>> 0;
}

export class Pools {
	readonly lists: Lists;
	private familiar: Word[];
	private everyday: Word[];
	private seen: Buffer;

	constructor(lists: Lists) {
		this.lists = lists;
		this.familiar = lists.words.filter((w) => w.n >= KNOWN);
		this.everyday = lists.words.filter((w) => w.n >= COMMON);
		this.seen = Buffer.from(lists.seen);
	}

	/** known gives the words that most know and that fit. */
	known(fits: (w: Word) => unknown): Word[] {
		return this.familiar.filter(fits);
	}

	/** common gives the words that everyone knows and that fit. */
	common(fits: (w: Word) => unknown): Word[] {
		return this.everyday.filter(fits);
	}

	private word(i: number): Buffer {
		return this.seen.subarray(this.lists.ends[i - 1] ?? 0, this.lists.ends[i]);
	}

	/** starting gives the words of the examples that start with some letters. */
	*starting(start: string): Generator<string> {
		const b = Buffer.from(start);
		const n = this.lists.ends.length;
		for (let i = partition(n, (i) => Buffer.compare(this.word(i), b) < 0); i < n; i++) {
			const w = this.word(i).toString();
			if (!w.startsWith(start)) return;
			yield w;
		}
	}

	hasStarting(start: string): boolean {
		return !this.starting(start).next().done;
	}

	/** together is true of two words that stand side by side in some example. */
	together(a: string, b: string): boolean {
		const { pairs } = this.lists;
		const key = pair(a, b);
		return pairs[partition(pairs.length, (i) => pairs[i] < key)] === key;
	}
}

const pair = (a: string, b: string) => digest(`${a} ${b}`);

/** Scan is what some of the examples hold: how many times each word, and the pairs. */
interface Scan {
	forms: Map<string, number>;
	pairs: Float64Array;
}

export function scan({ ex, parts }: { ex: Rows; parts: Span[] }) {
	const all = new Examples(ex);
	return (i: number): Scan => {
		const forms = new Map<string, number>();
		const pairs: number[] = [];
		for (const { text } of all.all(...parts[i])) {
			for (const w of pieces(text, /[^\p{Alphabetic}-]+/u)) add(forms, norm(w));
			const words = tokens(text);
			for (let k = 1; k < words.length; k++) pairs.push(pair(words[k - 1], words[k]));
		}
		return { forms, pairs: distinct([Float64Array.from(pairs)]) };
	};
}

/** Counts tells what words the examples have. */
export interface Counts {
	/** counts tells how many times the examples have each entry, in any form. */
	counts: Uint32Array;
	seen: string[];
	pairs: Float64Array;
}

/** count reads the examples. A form of many entries counts for the one that has the most of its own. */
export async function count(ix: Index, ex: Examples): Promise<Counts> {
	const parts = spans(ex.n);
	const forms = new Map<string, number>();
	const scans = await each(import.meta.url, scan, { ex: ex.bare, parts }, parts.length);
	for (const p of scans) for (const [w, n] of p.forms) add(forms, w, n);
	const sure = new Uint32Array(ix.n);
	const shared: [number[], number][] = [];
	for (const [w, n] of forms) {
		const ids = ix.lookup(w);
		if (ids.some((id) => ix.rec(id).lemma !== ix.rec(ids[0]).lemma)) shared.push([ids, n]);
		else for (const id of ids) sure[id] += n;
	}
	const counts = new Uint32Array(new SharedArrayBuffer(4 * ix.n));
	counts.set(sure);
	for (const [ids, n] of shared) {
		const most = Math.max(...ids.map((id) => sure[id]));
		for (const id of ids) if (sure[id] === most) counts[id] += n;
	}
	const seen = unique(Array.from(forms.keys(), trimHyphens).filter((w) => w)).sort(order);
	return { counts, seen, pairs: distinct(scans.map((p) => p.pairs)) };
}

const SHORT: Record<string, string> = { "t.": "tai", "yl.": "yleensä", "us.": "usein", "vars.": "varsinkin", "erit.": "erityisesti" };

/** spelled writes out the short forms of the dictionary. */
function spelled(text: string): string {
	return text.replace(/(?<=^\(*| \(*)(t|yl|us|vars|erit)\.(?= |$)/g, (s) => SHORT[s]);
}

/** meaning gives the first definition, if it is short and does not give the word away. */
function meaning(lemma: string, cut: number, ws: Wikt[]): string | undefined {
	const s = ws
		.filter((w) => !w.source)
		.flatMap((w) => w.senses)
		.find((s) => s.kind === "def" && s.text);
	if (!s) return;
	const text = spelled(s.text.replace(/\.+$/, ""));
	const words = tokens(text);
	const isBegun = (part: string) => runes(part) > 2 && words.some((w) => w.startsWith(take(part, 3)));
	// "niittykullero" tells "kullero".
	const has = (w: string) => (runes(lemma) > 4 ? w.includes(strip(lemma, 1)) : w.endsWith(lemma));
	const isGiven = isBegun(lemma) || isBegun(lemma.slice(0, cut)) || isBegun(lemma.slice(cut)) || words.some(has);
	// "jk", "jtak" and "jnk" are short for "jokin" and its forms.
	const isShort = words.some((w) => /^j(?![aeiouyäö])/.test(w) || w === "abstr");
	const isOdd = isShort || s.register.some((r) => ["halventava", "vanhentunut", "murre"].includes(r));
	const n = runes(text);
	return n >= 15 && n <= 110 && !isOdd && !/[:~*[=]/.test(text) && !isGrim(text) && !isGiven ? text : undefined;
}

function wordsOf(ix: Index, senses: Senses, count: (w: string) => number): Word[] {
	const out: Word[] = [];
	for (const [, { lemma, source, labels, cut }] of ix.all()) {
		const fits = source === KOTUS && !labels && allLower(lemma) && runes(lemma) > 2;
		if (!fits || isGrim(lemma) || out[out.length - 1]?.lemma === lemma) continue;
		const ws = ix.byLemma(lemma).flatMap((id) => senses.of(id));
		const synonyms = ws.flatMap((w) => w.related.flatMap(([kind, words]) => (kind === "Synonyymit" ? words : [])));
		out.push({ lemma, pos: ix.posOf(lemma), n: count(lemma), meaning: meaning(lemma, cut, ws), synonyms });
	}
	return out;
}

/** isOfLaw is true of a text that tells it is from a law. */
function isOfLaw(words: string[]): boolean {
	return words.some((w, i) => i > 0 && w.startsWith("lai") && ["tässä", "tämän"].includes(words[i - 1]));
}

/** few keeps at most n quotes, the same ones each time. */
function few(v: Quote[], n = Infinity): Quote[] {
	const all = sortBy(v, (q) => mix(new Digest().add(plain(q.text)).value));
	return all.filter((q, i) => i === 0 || plain(q.text) !== plain(all[i - 1].text)).slice(0, n);
}

/** pick finds the examples that suit a game: to tell where they are from, to leave a word out, or to doubt. */
export function pick({ ex, parts, common }: { ex: Rows; parts: Span[]; common: Set<string> }) {
	const all = new Examples(ex);
	return (i: number) => {
		const [quotes, gaps, doubts]: Quote[][] = [[], [], []];
		for (const { lemma, text: starred, source, url } of all.all(...parts[i])) {
			const text = plain(starred);
			const own = kindOf({ source, url });
			// Lönnrot also wrote of other things than proverbs.
			const kind = own === PROVERB && !source.includes("nalasku") ? BOOK : own;
			const isPlain = kind === WIKIPEDIA || kind === TATOEBA;
			const n = runes(text);
			if (n > 180 || (n < 50 && !isPlain) || isGrim(source) || !isWhole(text, 12, 180)) continue;
			const words = tokens(text);
			const quote = { text, kind, lemma, source, url };
			if (kind !== TATOEBA && n >= 50 && !isOfLaw(words)) quotes.push(quote);
			if (isPlain && n >= 50 && n <= 110 && words.length >= 8 && common.has(norm(lemma))) gaps.push({ ...quote, text: starred });
			if (isPlain && n <= 60 && words.length >= 3 && words.length <= 8) doubts.push(quote);
		}
		return [quotes, gaps, doubts];
	};
}

/** say puts some of the quotes in the potential mood. */
export function say({ dict, counts, some }: { dict: Dict; counts: Uint32Array; some: Quote[][] }) {
	const ix = indexOf(dict);
	const isEveryday = (w: string) => ix.lookup(w).some((id) => counts[id] >= COMMON);
	return (i: number) =>
		some[i].flatMap(({ text, kind, source, url }): Doubt[] => {
			let said = potential(ix, text);
			if (!said && kind === TATOEBA) {
				const made = doubt(ix, text, mix(new Digest().add(text).value));
				said = made ? potential(ix, made) : undefined;
				if (made) [text, source] = [made, `${source}, muokattu`];
			}
			return said && tokens(text).every(isEveryday) ? [{ text, said, source, url }] : [];
		});
}

function sayings(ix: Index, senses: Senses): Saying[] {
	const out = new Map<string, Saying>();
	for (const [, ws] of senses.all()) {
		for (const { phrase: whole, gloss, proverb = false } of ws.flatMap((w) => w.idioms)) {
			const phrase = whole.replace(/[.!]+$/, "");
			// A comma in an idiom stands between two ways to say it.
			const isClean = /^[\p{Alphabetic} ,-]*$/u.test(phrase) && !/[*~]/.test(gloss) && (proverb || !phrase.includes(","));
			if (!isClean || !(proverb || gloss) || runes(gloss) > 140 || isGrim(phrase) || isGrim(gloss)) continue;
			const words = tokens(phrase);
			if (words.length < 4 || words.length > 8 || !words.every((w) => ix.isListed(w) && !isSlot(ix, w))) continue;
			const key = norm(phrase);
			if (!out.has(key)) out.set(key, { phrase, gloss: spelled(gloss), proverb });
		}
	}
	return sorted(out).map((x) => x[1]);
}

/** compounds gives the parts that fit, with the other parts of their compounds. */
function compounds(ix: Index, counts: Uint32Array, fits: (part: string) => boolean): Compound[] {
	const [firsts, lasts] = [new Map<string, Set<string>>(), new Map<string, Set<string>>()];
	const add = (to: typeof firsts, part: string, other: string) => {
		const same = to.get(part);
		if (same) same.add(other);
		else to.set(part, new Set([other]));
	};
	for (const [id, { lemma, source, cut }] of ix.all()) {
		if (counts[id] < KNOWN || source !== KOTUS || !cut || !allLower(lemma)) continue;
		const [a, b] = [lemma.slice(0, cut), lemma.slice(cut)];
		if (isGrim(lemma) || isGrim(b) || !ix.byLemma(a).length || !ix.byLemma(b).length) continue;
		add(firsts, a, b);
		add(lasts, b, a);
	}
	const of = (all: typeof firsts, first: boolean) =>
		[...all].filter(([part, rest]) => rest.size >= PARTS && fits(part)).map(([part, rest]) => ({ part, first, rest: [...rest].sort(order) }));
	return [...of(lasts, false), ...of(firsts, true)].sort((a, b) => order(a.part, b.part));
}

export async function pools(dict: Dict, ix: Index, senses: Senses, ex: Examples, modern: Modern[], all: Counts): Promise<Pools> {
	const { counts, pairs } = all;
	const count = (w: string) => Math.max(0, ...ix.byLemma(w).map((id) => counts[id]));
	const words = wordsOf(ix, senses, count);
	const common = new Set(words.filter((w) => w.n >= COMMON).map((w) => w.lemma));

	let parts = spans(ex.n);
	const picked = await each(import.meta.url, pick, { ex: ex.bare, parts, common }, parts.length);
	const [quotes, gaps, doubts] = [0, 1, 2].map((k) => picked.flatMap((p) => p[k]));
	const plain = few(doubts);
	parts = spans(plain.length);
	const some = parts.map((p) => plain.slice(...p));
	let end = 0;
	const seen = all.seen.map((w) => Buffer.from(w));
	return new Pools({
		words,
		all: modern
			.filter((m) => !m.word.includes("-"))
			.map(({ word }) => ({ word, letters: letterSet(word), known: count(word) >= KNOWN && !isGrim(word) && !word.endsWith("seksi") })),
		quotes: [PROVERB, BOOK, PARLIAMENT, LAW, WIKIPEDIA].flatMap((kind) =>
			few(
				quotes.filter((q) => q.kind === kind),
				4000,
			),
		),
		gaps: few(gaps, 8000),
		doubts: (await each(import.meta.url, say, { dict, counts, some }, some.length)).flat(),
		sayings: sayings(ix, senses),
		compounds: compounds(ix, counts, (w) => common.has(w)),
		pairs: new Float64Array(share(new Uint8Array(pairs.buffer))),
		seen: share(Buffer.concat(seen)),
		ends: Uint32Array.from(seen, (w) => (end += w.length)),
	});
}
