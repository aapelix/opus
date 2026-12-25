/** Lays out browse.bin: the examples and sayings by their words. */

import { Items as Bits, KINDS, OWN, PAIR_BITS, pairHash, starred } from "../../engine/src/browse.ts";
import { each, spans, type Span } from "./each.ts";
import type { Index } from "./engine.ts";
import { Examples, fromOldBooks, type Ex, type Rows } from "./examples.ts";
import { Writer, digest, written } from "./files.ts";
import type { Senses } from "./senses.ts";
import { distinct, group, lower, norm, order, pieces, runes, sorted, take, tokens } from "./text.ts";

/** Kinds of items. */
const IDIOM = 0;
export const PROVERB = 1;
export const BOOK = 2;
const WIKTIONARY = 3;
export const PARLIAMENT = 4;
export const LAW = 5;
export const WIKIPEDIA = 6;
export const TATOEBA = 7;

/** ITEMS is more than there are items, so that a number can hold one and what it is sorted by. */
const ITEMS = 2 ** 21;

export function kindOf({ source, url }: Pick<Ex, "source" | "url">): number {
	if (fromOldBooks(source)) return PROVERB;
	if (url.startsWith("https://www.gutenberg.org/")) return BOOK;
	if (url.startsWith("https://tatoeba.org/")) return TATOEBA;
	if (source.startsWith("Eduskun")) return PARLIAMENT;
	return source.startsWith("Finlex") ? LAW : WIKIPEDIA;
}

export function plain(s: string): string {
	return s.replaceAll("**", "");
}

/** dateOf reads "3.5.1999" or a year from the name of a source, as 19990503. */
export function dateOf(source: string): number {
	const isYear = (y: number) => y >= 1500 && y <= 2100;
	for (const w of source.split(/[ (),]/)) {
		const [d, m = 0, y = 0] = w.split(".").map((n) => (/^\d{1,9}$/.test(n) ? Number(n) : 0));
		if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && isYear(y)) return y * 10000 + m * 100 + d;
	}
	const years = pieces(source, /\D+/).filter((w) => w.length === 4);
	return (years.map(Number).findLast(isYear) ?? 0) * 10000;
}

const LAST: Record<string, string> = { å: "{", ä: "|", ö: "}" };

/** collate gives what a text is sorted by: å, ä and ö go last. */
function collate(s: string): string {
	let out = "";
	for (const c of take(s.replace(/^[^\p{Alphabetic}\p{N}]+/u, ""), 40)) out += LAST[lower(c)] ?? lower(c);
	return out;
}

/** Own is an item that the examples don't have. */
interface Own {
	text: string;
	gloss: string;
	en: string;
	source: string;
	lemma: string;
}

/** Items are by kind. One of the owns has OWN in its number, and the rest are examples. */
interface Items {
	kinds: number[][];
	owns: Own[];
}

const digestOf = (text: string) => digest(norm(text));

/** sort gives the kinds of some of the examples and the digests of their texts. */
export function sort({ ex, parts }: { ex: Rows; parts: Span[] }) {
	const all = new Examples(ex);
	return (i: number) => Array.from(all.all(...parts[i]), (x): [number, number] => [kindOf(x), digestOf(plain(x.text))]);
}

async function collect(ix: Index, senses: Senses, ex: Examples): Promise<Items> {
	const kinds: number[][] = Array.from({ length: KINDS }, () => []);
	const owns: Own[] = [];
	const seen = new Set<number>();
	const isFresh = (digest: number) => seen.size < seen.add(digest).size;
	const add = (kind: number, own: Own) => kinds[kind].push(OWN | (owns.push(own) - 1));
	const idioms = new Map<string, Own>();
	for (const [id, ws] of senses.all()) {
		const { lemma } = ix.rec(id);
		for (const w of ws) {
			const quotes = [...w.senses.flatMap((s) => s.examples), ...w.idioms.flatMap((i) => i.examples), ...(w.quotes ?? [])];
			for (const { text, source } of quotes) {
				if (isFresh(digestOf(plain(text)))) add(WIKTIONARY, { text: plain(text), gloss: "", en: "", source: source ?? "", lemma });
			}
		}
		for (const i of ws.flatMap((w) => w.idioms)) {
			const key = norm(i.phrase);
			let own = idioms.get(key);
			if (!own) {
				own = { text: i.phrase, gloss: "", en: i.en ?? "", source: i.source ? "Englanninkielinen Wikisanakirja" : "", lemma };
				idioms.set(key, own);
				add(i.proverb ? PROVERB : IDIOM, own);
			}
			own.gloss ||= i.gloss;
		}
	}
	const words = (s: string) => tokens(s).join(" ");
	const said = new Set([...idioms.keys()].map(words));
	const parts = spans(ex.n);
	(await each(import.meta.url, sort, { ex: ex.bare, parts }, parts.length)).flat().forEach(([kind, digest], i) => {
		if (!(kind === PROVERB && said.has(words(plain(ex.at(i).text)))) && isFresh(digest)) kinds[kind].push(i);
	});
	return { kinds, owns };
}

/** Part is what some of the items hold. */
interface Part {
	words: string[];
	/** posts has the items of each word, in turn, and ends tells where those of each end. */
	posts: Uint32Array;
	ends: number[];
	/** pairs are the hashes of two words with the item they are in. */
	pairs: Float64Array;
	/** Items are sorted by their texts, lengths and dates. */
	texts: string[];
	lengths: number[];
	dates: number[];
}

/** look reads some of the items. */
export function look({ ex, kinds, owns, parts }: { ex: Rows; kinds: number[][]; owns: Own[]; parts: Span[] }) {
	const all = new Examples(ex);
	const items = kinds.flatMap((v, kind) => v.map((at) => ({ kind, at })));
	return (part: number): Part => {
		const words = new Map<string, number[]>();
		const pairs: number[] = [];
		const [texts, lengths, dates]: [string[], number[], number[]] = [[], [], []];
		const [from, to] = parts[part];
		for (let i = from; i < to; i++) {
			const { kind, at } = items[i];
			const x = at & OWN ? owns[at ^ OWN] : { ...all.at(at), gloss: "" };
			const text = plain(x.text);
			for (const s of [text, x.gloss]) {
				const [whole, own] = [norm(s), tokens(s)];
				own.forEach((w, k) => {
					if (k + 1 < own.length && whole.includes(`${w} ${own[k + 1]}`)) pairs.push(pairHash(w, own[k + 1]) * ITEMS + i);
					const same = words.get(w);
					if (!same) words.set(w, [i]);
					else if (same[same.length - 1] !== i) same.push(i);
				});
			}
			texts.push(collate(text));
			lengths.push(runes(text));
			dates.push(kind === WIKIPEDIA ? 0 : dateOf(x.source));
		}
		const posts = Uint32Array.from([...words.values()].flat());
		let end = 0;
		const ends = Array.from(words.values(), (v) => (end += v.length));
		return { words: [...words.keys()], posts, ends, pairs: Float64Array.from(pairs), texts, lengths, dates };
	};
}

/** ordered gives the items by a number that each has. */
function ordered(by: number[]): Float64Array {
	return Float64Array.from(by, (n, i) => n * ITEMS + i)
		.sort()
		.map((n) => n % ITEMS);
}

/** Listed is a word and the items it is in, in parts. */
type Listed = [word: string, items: Uint32Array[]];

/** starts lists together the items of words that start alike, if there are more than many words. The words are in order. */
export function* starts(words: Listed[], n: number, many: number, start = ""): Generator<Listed> {
	for (let i = 0; i < words.length; ) {
		const longer = take(words[i][0], runes(start) + 1);
		let end = i + 1;
		if (longer !== start) while (end < words.length && words[end][0].startsWith(longer)) end++;
		if (end - i > many) {
			const same = words.slice(i, end);
			const set = new Bits(n);
			for (const [, items] of same) for (const v of items) v.forEach((item) => set.add(item));
			yield [starred(longer), [Uint32Array.from(set.list())]];
			yield* starts(same, n, many, longer);
		}
		i = end;
	}
}

/** packed writes a list of some of n items for addAll of the engine to read. */
export function packed(items: Uint32Array[], n: number): Uint8Array {
	const list = written((w) => {
		let last = 0;
		for (const v of items) {
			for (const item of v) {
				w.num(item - last);
				last = item;
			}
		}
	});
	if (list.length < 4 * Math.ceil(n / 32)) return list;
	const all = new Bits(n);
	for (const v of items) v.forEach((item) => all.add(item));
	return new Uint8Array(all.bits.buffer);
}

/** browse lays out browse.bin and tells how much of its start is hot. */
export async function browse(ix: Index, senses: Senses, ex: Examples): Promise<[Buffer, number]> {
	const PER_BUCKET = 64;
	/** MANY is how many words the engine reads through at most to find those with a start. */
	const MANY = 8 * PER_BUCKET;
	const { kinds, owns } = await collect(ix, senses, ex);
	const n = kinds.reduce((n, v) => n + v.length, 0);
	const parts = spans(n);
	const looked = await each(import.meta.url, look, { ex: ex.bare, kinds, owns, parts }, parts.length);
	/** by has the posts of each word. */
	const by = new Map<string, Uint32Array[]>();
	for (const { words, posts, ends } of looked) words.forEach((w, i) => group(by, w, posts.subarray(ends[i - 1] ?? 0, ends[i])));
	for (const [start, items] of [...starts(sorted(by), n, MANY)]) by.set(start, items);
	const words = sorted(by);
	const pairs = distinct(looked.map((p) => p.pairs));
	const texts = looked.flatMap((p) => p.texts);
	const lengths = looked.flatMap((p) => p.lengths);
	const dates = looked.flatMap((p) => p.dates);
	const NEVER = 2 ** 30;

	const w = new Writer();
	const buckets = Math.ceil(words.length / PER_BUCKET);
	const head = w.reserve(16 + KINDS + 4);
	const [bucketsAt, topsAt, pairAt] = [w.reserve(buckets + 1), w.reserve(buckets), w.reserve((1 << PAIR_BITS) + 1)];
	for (let i = 0; i < buckets; i++) {
		w.mark(topsAt + 4 * i);
		w.str(words[i * PER_BUCKET][0]);
	}
	w.align();
	const hot = w.at;
	kinds.forEach((v, kind) => v.forEach((at) => w.u32(kind * 2 ** 28 + at)));
	const sorts = [
		texts.map((_, i) => i).sort((a, b) => order(texts[a], texts[b])),
		ordered(lengths),
		ordered(dates.map((d) => NEVER - d)),
		// What has no date goes last here too.
		ordered(dates.map((d) => d || NEVER)),
	];
	const table = (v: ArrayLike<number>) => {
		w.align();
		const at = w.at;
		for (let i = 0; i < v.length; i++) w.u32(v[i]);
		return at;
	};
	const orders = sorts.map(table);
	const places = sorts.map((v) => {
		const out = new Uint32Array(n);
		v.forEach((item, i) => (out[item] = i));
		return table(out);
	});
	const ownAt = w.reserve(owns.length + 1);
	owns.forEach((o, i) => {
		w.mark(ownAt + 4 * i);
		for (const s of [o.text, o.gloss, o.en, o.source, o.lemma]) w.str(s);
	});
	w.mark(ownAt + 4 * owns.length);
	const posts = new Writer();
	words.forEach(([word, items], i) => {
		if (i % PER_BUCKET === 0) w.mark(bucketsAt + (4 * i) / PER_BUCKET);
		w.str(word);
		const at = posts.at;
		posts.bytes(packed(items, n));
		w.num(at);
		w.num(posts.at - at);
	});
	w.mark(bucketsAt + 4 * buckets);
	const postings = w.at;
	w.bytes(posts.done());
	const pairsAt = w.at;
	let next = 0;
	pairs.forEach((p, i) => {
		const hash = Math.floor(p / ITEMS);
		for (; next <= hash >>> (32 - PAIR_BITS); next++) w.put(pairAt + 4 * next, i);
		w.u16(hash & 0xffff);
		w.u32(p % ITEMS);
	});
	for (; next <= 1 << PAIR_BITS; next++) w.put(pairAt + 4 * next, pairs.length);
	const fields = [hot, n, buckets, pairs.length, hot, ownAt, postings, ...orders, pairsAt, bucketsAt, topsAt, pairAt, 0];
	for (const v of kinds) fields.push(fields[fields.length - 1] + v.length);
	fields.push(...places);
	fields.forEach((v, i) => w.put(head + 4 * i, v));
	return [w.done(), hot];
}
