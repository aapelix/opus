/** Reads words.bin, which sana/src/words.ts writes. */

import { Data, type Reader } from "./data.ts";
import type { Index } from "./dict.ts";
import { Fst } from "./fst.ts";
import { norm, order, runes } from "./text.ts";

/** Clause has the lemmas each word can be, as places in the meanings, and whether its first word is its head. */
export interface Clause {
	words: number[][];
	isHeaded: boolean;
}

export type Way = "verb" | "noun" | "simile" | "double" | "fixed";
export const WAYS: Way[] = ["verb", "noun", "simile", "double", "fixed"];

export interface Idiom {
	phrase: string[];
	then: string[];
	like: string;
	way: Way;
	isRude: boolean;
}

export interface Fixed {
	then: string[];
	instead: string;
	isRude: boolean;
}

/** The parts of words.bin. */
const WEIGHTS = 0;
const NAMES = 1;
const TOP = 2;
const SYNONYMS = 3;
const SAYINGS = 4;
const MEANING = 5;
const OF_WORD = 6;
export const SHARED = 7;
export const DARK = 8;
export const RELAXED = 9;
export const FORMAL = 10;
export const RUDE = 11;

const MOST = 8;

export class Words {
	private d: Data;
	private n: number;
	private names: Fst;

	/** n is how many entries there are. */
	constructor(b: Uint8Array, n: number) {
		this.d = new Data(b);
		this.n = n;
		this.names = new Fst(b.subarray(this.part(NAMES), this.part(TOP)));
	}

	private part(i: number): number {
		return this.d.u32(4 * i);
	}

	/** weight says how common an entry is. */
	weight(id: number): number {
		return id < this.n ? this.d.u16(this.part(WEIGHTS) + 2 * id) : 0;
	}

	/** isName is true if w, in lower case, is written with a capital. */
	isName(w: string): boolean {
		return this.names.get(w) !== undefined;
	}

	synonyms(id: number): string[] {
		const at = this.part(SYNONYMS);
		let [lo, hi] = [0, this.d.u32(at)];
		while (lo < hi) {
			const mid = (lo + hi) >>> 1;
			const row = at + 4 + 8 * mid;
			const found = this.d.u32(row);
			if (found === id) return this.d.read(this.d.u32(row + 4)).strs();
			if (found < id) lo = mid + 1;
			else hi = mid;
		}
		return [];
	}

	saying(i: number): Saying {
		return new Saying(this.d.read(this.d.u32(this.part(SAYINGS) + 4 + 4 * i)));
	}

	/** meaning finds a lemma among the meanings of sayings. */
	meaning(lemma: string): number | undefined {
		return this.d.find(this.part(MEANING), lemma)?.[0];
	}

	/** meantBy gives the clauses a lemma is in, each as a saying and which of its clauses. */
	meantBy(lemma: number): [number, number][] {
		const r = this.d.read(this.d.u32(this.part(MEANING) + 4 + 4 * lemma));
		r.str();
		return r.list(() => [r.num(), r.num()]);
	}

	sayingsOf(lemma: string): number[] {
		return this.d.find(this.part(OF_WORD), lemma)?.[1].nums() ?? [];
	}

	lexicon(i: number): Lexicon {
		return new Lexicon(this.d, this.part(i));
	}

	/** suggest gives the entries whose lemmas start with q, best first. */
	suggest(ix: Index, q: string): number[] {
		const key = norm(q);
		if (runes(key) < 2) return [];
		return this.d.find(this.part(TOP), key)?.[1].nums() ?? best(ix, key, (id) => this.weight(id));
	}
}

/** best gives the entries whose lemmas start with q, those of most weight first. */
export function best(ix: Index, q: string, weight: (id: number) => number): number[] {
	const found: { lemma: string; id: number; weight: number; length: number }[] = [];
	ix.complete(q, (lemma, id) => {
		let most = 0;
		for (let i = id; i < ix.n && norm(ix.rec(i).lemma) === lemma; i++) most = Math.max(most, weight(i));
		found.push({ lemma, id, weight: most, length: runes(lemma) });
	});
	const isOther = (lemma: string) => Number(lemma !== q);
	found.sort((a, b) => isOther(a.lemma) - isOther(b.lemma) || b.weight - a.weight || a.length - b.length || order(a.lemma, b.lemma));
	return found.slice(0, MOST).map((x) => x.id);
}

export class Saying {
	readonly phrase: string;
	readonly gloss: string;
	readonly lemma: string;
	private clauses: Reader;

	constructor(r: Reader) {
		this.phrase = r.str();
		this.gloss = r.str();
		this.lemma = r.str();
		this.clauses = r;
	}

	clause(k: number): Clause {
		const r = this.clauses;
		const { at } = r;
		r.num();
		const read = (): Clause => {
			const n = r.num();
			return { words: Array.from({ length: n >> 1 }, () => r.nums()), isHeaded: n % 2 === 1 };
		};
		for (let i = 0; i < k; i++) read();
		const clause = read();
		r.at = at;
		return clause;
	}
}

export class Lexicon {
	private d: Data;
	private at: number;

	constructor(d: Data, at: number) {
		this.d = d;
		this.at = at;
	}

	idioms(lemma: string): Idiom[] {
		const r = this.d.find(this.d.u32(this.at), lemma)?.[1];
		if (!r) return [];
		return r.list(() => {
			const n = r.num();
			return { isRude: n % 2 === 1, way: WAYS[n >> 1], phrase: r.strs(), then: r.strs(), like: r.str() };
		});
	}

	fixed(word: string): Fixed[] {
		const r = this.d.find(this.d.u32(this.at + 4), word)?.[1];
		return r ? r.list(() => ({ isRude: r.num() === 1, then: r.strs(), instead: r.str() })) : [];
	}
}

export interface Def {
	text: string;
	register: string[];
}

/** Defs are the first definition of each entry, in first.bin. */
export class Defs {
	private d: Data;

	constructor(b: Uint8Array) {
		this.d = new Data(b);
	}

	get(id: number): Def | undefined {
		const [at, end] = [this.d.u32(4 * id), this.d.u32(4 * id + 4)];
		if (at === end) return;
		const r = this.d.read(at);
		const def: Def = { text: r.str(), register: [] };
		while (r.at < end) def.register.push(r.str());
		return def;
	}

	of(ix: Index, lemma: string): Def | undefined {
		for (const id of ix.byLemma(lemma)) {
			const def = this.get(id);
			if (def) return def;
		}
	}
}
