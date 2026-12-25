/** Finds examples and sayings by their words, in browse.bin, which sana/src/browse.ts lays out. */

import { BLOCK, type Blob } from "./blob.ts";
import type { Examples } from "./corpus.ts";
import { Reader } from "./data.ts";
import type { Index } from "./dict.ts";
import { hash, norm, order, partition, range, spaced, take, tokens, trim, unique } from "./text.ts";

export const KINDS = 8;
/** OWN marks the items that are not examples. */
export const OWN = 1 << 27;
export const PAIR_BITS = 16;
const PAIR = 6;
const MOST_TERMS = 8;
const LONGEST = 200;
/** DOUBTED is the most items a phrase is found in for them to be read through to be sure. */
const DOUBTED = 100;
/** TELLING is how many of the first words of a phrase are looked for. */
const TELLING = 12;
/** STEP is how much of an order is read at once. */
const STEP = BLOCK / 4;

export type Sort = "source" | "alphabet" | "shortest" | "longest" | "newest" | "oldest";
/** ORDERS are where in the file each order is. */
const ORDERS = { alphabet: 0, shortest: 1, longest: 1, newest: 2, oldest: 3 };

export interface Found {
	text: string;
	gloss: string;
	en: string;
	source: string;
	url: string;
	original: string;
	lemma: string;
}

export interface Page {
	items: Found[];
	total: number;
	counts: number[];
}

/** Items is a set of items, each a bit. */
class Items {
	readonly bits: Uint32Array;

	constructor(n: number) {
		this.bits = new Uint32Array(Math.ceil(n / 32));
	}

	add(i: number): void {
		this.bits[i >>> 5] |= 1 << i;
	}

	has(i: number): boolean {
		return ((this.bits[i >>> 5] >>> i) & 1) === 1;
	}

	/** keep takes out what is not in another set. */
	keep(other: Items): void {
		for (let i = 0; i < this.bits.length; i++) this.bits[i] &= other.bits[i];
	}

	/** count tells how many there are from one place to another. */
	count(from: number, to: number): number {
		let n = 0;
		for (let i = from >>> 5; 32 * i < to; i++) {
			let w = this.bits[i];
			if (32 * i < from) w &= -1 << from;
			if (32 * (i + 1) > to) w &= (1 << to) - 1;
			n += ones(w);
		}
		return n;
	}

	list(): number[] {
		const out: number[] = [];
		this.bits.forEach((w, i) => {
			for (; w; w &= w - 1) out.push(32 * i + 31 - Math.clz32(w & -w));
		});
		return out;
	}
}

/** ones counts the bits that are set. */
function ones(w: number): number {
	w -= (w >>> 1) & 0x55555555;
	w = (w & 0x33333333) + ((w >>> 2) & 0x33333333);
	return Math.imul((w + (w >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** Term is a word in all its forms, the start of a word, or a phrase. */
type Term = { forms: Set<string> } | { start: string } | { phrase: string };

function matches(term: Term, w: string): boolean {
	if ("forms" in term) return term.forms.has(w);
	return "start" in term ? w.startsWith(term.start) : tokens(term.phrase).includes(w);
}

function termsOf(ix: Index, q: string): Term[] {
	const out: Term[] = [];
	const word = (w: string) => ({ forms: new Set([w, ...ix.lookup(w).flatMap((id) => ix.allForms(id).texts.map(norm))]) });
	take(q, LONGEST)
		.split(/["”“»]/)
		.forEach((piece, i) => {
			if (i % 2 === 0) for (const w of spaced(piece)) out.push(...tokens(w).map((t) => (w.endsWith("*") ? { start: t } : word(t))));
			else if (tokens(piece).length) out.push({ phrase: norm(piece) });
		});
	return out.slice(0, MOST_TERMS);
}

/** mark puts stars around the words of a text that match a term. */
function mark(text: string, terms: Term[]): string {
	if (!terms.length) return text;
	return text.replace(/[\p{Alphabetic}-]+/gu, (w) => (tokens(w).some((t) => terms.some((q) => matches(q, t))) ? `**${w}**` : w));
}

/** pairHash tells pairs of words apart, most of the time. */
export function pairHash(x: string, y: string): number {
	const h = hash(`${x} ${y}`);
	return (h ^ (h >>> 15)) >>> 0;
}

/** Post is where the items of a word are listed, and in how many bytes. */
type Post = [number, number];

export class Browse {
	private b: Blob;
	private ex: Examples;
	private n: number;
	private buckets: number;
	private items: number;
	private own: number;
	private postings: number;
	private orders: number[];
	private pairs: number;
	private bucketAt: number;
	private tops: number;
	private pairAt: number;
	private kinds: [number, number][];
	/** known has the first words of buckets that were read before. */
	private known: Record<number, string> = {};

	constructor(b: Blob, ex: Examples) {
		const h = (i: number) => b.hot.u32(4 + 4 * i);
		this.b = b;
		this.ex = ex;
		this.n = h(0);
		this.buckets = h(1);
		this.items = h(3);
		this.own = h(4);
		this.postings = h(5);
		this.orders = [h(6), h(7), h(8), h(9)];
		this.pairs = h(10);
		this.bucketAt = h(11);
		this.tops = h(12);
		this.pairAt = h(13);
		this.kinds = Array.from({ length: KINDS }, (_, k) => [h(14 + k), h(15 + k)]);
	}

	private async item(i: number): Promise<Found> {
		const [v] = await this.b.u32s(this.items + 4 * i, 1);
		const k = v & (OWN - 1);
		if (v & OWN) {
			const r = await this.b.span(this.own, k);
			return { text: r.str(), gloss: r.str(), en: r.str(), source: r.str(), lemma: r.str(), url: "", original: "" };
		}
		const [x, lemma] = await Promise.all([this.ex.get(k), this.ex.lemmaOf(k)]);
		return { ...x, lemma, gloss: "", en: "" };
	}

	/** top gives the first word of a bucket. */
	private top(i: number): string {
		return (this.known[i] ??= this.b.hot.read(this.b.hot.u32(this.tops + 4 * i)).str());
	}

	/** bucketOf gives the last bucket that starts with w or a word before it. */
	private bucketOf(w: string): number {
		return partition(this.buckets, (i) => order(this.top(i), w) <= 0) - 1;
	}

	/** posts reads the words of buckets first to last and keeps some. */
	private async posts(first: number, last: number, isKept: (w: string) => boolean): Promise<Post[]> {
		const [at, end] = [this.b.hot.u32(this.bucketAt + 4 * first), this.b.hot.u32(this.bucketAt + 4 * (last + 1))];
		const r = new Reader(await this.b.bytes(at, end - at));
		const out: Post[] = [];
		while (r.at < r.b.length) {
			const w = r.str();
			const post: Post = [r.num(), r.num()];
			if (isKept(w)) out.push(post);
		}
		return out;
	}

	private async starting(p: string): Promise<Items> {
		const first = Math.max(0, this.bucketOf(p));
		let last = first;
		while (last + 1 < this.buckets && this.top(last + 1).startsWith(p)) last++;
		return this.set(await this.posts(first, last, (w) => w.startsWith(p)));
	}

	/** having finds the items with one of the forms. */
	private async having(forms: Set<string>): Promise<Items> {
		const buckets = unique(Array.from(forms, (f) => this.bucketOf(f))).filter((i) => i >= 0);
		const posts = await Promise.all(buckets.map((i) => this.posts(i, i, (w) => forms.has(w))));
		return this.set(posts.flat().sort((a, b) => a[0] - b[0]));
	}

	/**
	 * set reads where words are listed. Words next to each other are listed
	 * next to each other, so it reads them together, up to a block.
	 */
	private async set(posts: Post[]): Promise<Items> {
		const runs: Post[][] = [];
		posts.forEach((post, i) => {
			const [at, n] = posts[i - 1] ?? [-1, 0];
			if (at + n === post[0] && Math.floor(at / BLOCK) === Math.floor(post[0] / BLOCK)) runs[runs.length - 1].push(post);
			else runs.push([post]);
		});
		const set = new Items(this.n);
		const read = async (run: Post[]) => {
			const from = run[0][0];
			const last = run[run.length - 1];
			const b = await this.b.bytes(this.postings + from, last[0] + last[1] - from);
			for (const [at, n] of run) addAll(set, b, at - from, at + n - from);
		};
		await Promise.all(runs.map(read));
		return set;
	}

	/** pair finds the items with y right after x. */
	private async pair(x: string, y: string): Promise<Items> {
		const h = pairHash(x, y);
		const k = this.pairAt + 4 * (h >>> (32 - PAIR_BITS));
		const [from, to] = [this.b.hot.u32(k), this.b.hot.u32(k + 4)];
		const b = await this.b.bytes(this.pairs + PAIR * from, PAIR * (to - from));
		const set = new Items(this.n);
		for (let i = 0; i < b.length; i += PAIR) {
			if ((b[i] | (b[i + 1] << 8)) === (h & 0xffff)) set.add(b[i + 2] | (b[i + 3] << 8) | (b[i + 4] << 16) | (b[i + 5] << 24));
		}
		return set;
	}

	private async phrase(text: string): Promise<Items> {
		const words = tokens(text);
		const first = words.slice(0, TELLING);
		const parts: Promise<Items>[] = [];
		const paired = new Set<number>();
		for (let i = 1; i < first.length; i++) {
			if (!text.includes(`${first[i - 1]} ${first[i]}`)) continue;
			paired.add(i - 1).add(i);
			parts.push(this.pair(first[i - 1], first[i]));
		}
		first.forEach((w, i) => {
			if (!paired.has(i)) parts.push(this.having(new Set([w])));
		});
		const set = await all(parts);
		const found = set.list();
		if (found.length > DOUBTED || (words.length <= 2 && text === words.join(" "))) return set;
		const out = new Items(this.n);
		const check = async (i: number) => {
			const f = await this.item(i);
			if (norm(f.text.replaceAll("**", "")).includes(text) || norm(f.gloss).includes(text)) out.add(i);
		};
		await Promise.all(found.map(check));
		return out;
	}

	private find(term: Term): Promise<Items> {
		if ("forms" in term) return this.having(term.forms);
		return "start" in term ? this.starting(term.start) : this.phrase(term.phrase);
	}

	/** page finds take items of the kinds wanted, or of all kinds, after skipping some. */
	async page(ix: Index, q: string, wanted: number[], by: Sort, skip: number, take: number): Promise<Page> {
		const terms = termsOf(ix, q);
		const set = terms.length ? await all(terms.map((t) => this.find(t))) : trim(q) ? new Items(this.n) : undefined;
		const counts = this.kinds.map(([from, to]) => (set ? set.count(from, to) : to - from));
		const kinds = wanted.length ? wanted : range(0, KINDS);
		const total = kinds.reduce((n, k) => n + counts[k], 0);
		const spans = kinds.map((k) => this.kinds[k]);
		const isGood = (i: number) => (!set || set.has(i)) && spans.some(([from, to]) => from <= i && i < to);
		const found = await this.walk(by, skip, Math.min(take, total - skip), isGood);
		const items = await Promise.all(found.map((i) => this.item(i)));
		for (const f of items) f.text = mark(f.text.replaceAll("**", ""), terms);
		return { items, total, counts };
	}

	/**
	 * walk goes through the items in order until it has found enough. It reads
	 * twice as much each time, so that long walks have few waits.
	 */
	private async walk(by: Sort, skip: number, take: number, isGood: (i: number) => boolean): Promise<number[]> {
		const out: number[] = [];
		if (take <= 0) return out;
		const isDone = (i: number) => isGood(i) && --skip < 0 && out.push(i) === take;
		if (by === "source") {
			for (let i = 0; i < this.n; i++) if (isDone(i)) break;
			return out;
		}
		const at = this.orders[ORDERS[by]];
		const read = (k: number) => {
			const [from, to] = [k * STEP, Math.min(this.n, (k + 1) * STEP)];
			return this.b.u32s(at + 4 * (by === "longest" ? this.n - to : from), to - from);
		};
		const steps = Math.ceil(this.n / STEP);
		for (let k = 0; k < steps; k = 2 * k + 1) {
			for (const part of await Promise.all(range(k, Math.min(steps, 2 * k + 1)).map(read))) {
				const n = part.length;
				for (let i = 0; i < n; i++) if (isDone(part[by === "longest" ? n - 1 - i : i])) return out;
			}
		}
		return out;
	}
}

/** addAll adds the items listed from one place to another, each as how much it is past the last. */
function addAll(set: Items, b: Uint8Array, from: number, to: number): void {
	let item = 0;
	while (from < to) {
		let n = 0;
		let shift = 0;
		let x;
		do {
			x = b[from++];
			n |= (x & 0x7f) << shift;
			shift += 7;
		} while (x >= 0x80);
		item += n;
		set.add(item);
	}
}

/** all gives what is in every set. */
async function all(sets: Promise<Items>[]): Promise<Items> {
	const [out, ...rest] = await Promise.all(sets);
	for (const s of rest) out.keep(s);
	return out;
}
