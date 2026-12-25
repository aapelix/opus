/** Draws words, names and sentences at random from random.bin, which sana/src/random writes. */

import type { App } from "./app.ts";
import { Data, type Reader } from "./data.ts";
import { F, spell, tagOf, type Endings } from "./morph.ts";
import { upperFirst } from "./text.ts";

/** The kinds of parts a sentence has. */
export const TEXT = 0;
export const NOUN = 1;
export const ADJECTIVE = 2;
export const ACT = 3;
export const MANNER = 4;
export const NAME = 5;
export const GROUP = 6;

/**
 * COMPLEMENTS are the bits of what some verbs always have. Those that a verb
 * must have are told again, moved by MUST.
 */
export const COMPLEMENTS = 0xfff << 3;
export const MUST = 16;

/** suits is true if a verb that takes something can be where it has needs. */
export function suits(takes: number, needs: number): boolean {
	return (needs & ~takes) === 0 && ((takes >>> MUST) & COMPLEMENTS & ~needs) === 0;
}

/** SUFFIXES and CLITICS are named in the parts by their places here. */
export const SUFFIXES = ["", "ni", "si", "nsa", "mme", "nne"];
export const CLITICS = ["", "kin", "kaan", "ko", "han", "pa"];

/** CLASSES are the classes to draw words from, first those of entries. */
export const CLASSES = [
	...["substantiivi", "adjektiivi", "verbi", "adverbi", "pronomini", "numeraali", "interjektio", "mies", "nainen", "sukunimi", "kunta"],
];
export const OF_ENTRIES = 7;
/** LENGTHS are those of a sentence, by its words. */
export const LENGTHS = ["lyhyt", "keski", "pitkä"];

const MOST = 50;
const TRIES = 400;

/** high gives the high half of the product of two numbers of 32 bits. */
function high(a: number, b: number): number {
	const [al, ah, bl, bh] = [a & 0xffff, a >>> 16, b & 0xffff, b >>> 16];
	const mid = ah * bl + ((al * bl) >>> 16);
	return (ah * bh + Math.floor(mid / 0x10000) + (((mid & 0xffff) + al * bh) / 0x10000)) | 0;
}

/** Rng is splitmix64, in halves of 32 bits. */
export class Rng {
	private hi: number;
	private lo: number;

	constructor(seed: bigint | number) {
		const s = BigInt.asUintN(64, BigInt(seed));
		this.hi = Number(s >> 32n) | 0;
		this.lo = Number(s & 0xffffffffn) | 0;
	}

	/** below draws a number from 0 to n-1. */
	below(n: number): number {
		const lo = (this.lo >>> 0) + 0x7f4a7c15;
		this.hi = (this.hi + 0x9e3779b9 + (lo > 0xffffffff ? 1 : 0)) | 0;
		this.lo = lo | 0;
		let [h, l] = [this.hi, this.lo];
		const mix = (by: number, bh: number, bl: number) => {
			const x = l ^ ((l >>> by) | (h << (32 - by)));
			const y = h ^ (h >>> by);
			h = (high(x >>> 0, bl) + Math.imul(x, bh) + Math.imul(y, bl)) | 0;
			l = Math.imul(x, bl);
		};
		mix(30, 0xbf58476d, 0x1ce4e5b9);
		mix(27, 0x94d049bb, 0x133111eb);
		l ^= (l >>> 31) | (h << 1);
		h ^= h >>> 31;
		n = Math.max(1, n);
		const part = (rest: number, x: number) => (rest * 0x10000 + x) % n;
		return part(part((h >>> 0) % n, l >>> 16), l & 0xffff);
	}
}

/** List is a list of numbers of the same size, to draw from. */
class List {
	private d: Data;
	private at: number;

	constructor(d: Data, at: number) {
		this.d = d;
		this.at = at;
	}

	get length(): number {
		return this.d.u32(this.at);
	}

	get(i: number): number {
		return this.d.u32(this.at + 4 + 4 * i);
	}

	draw(r: Rng): number {
		return this.get(r.below(this.length));
	}

	/** read opens what the list has the place of. */
	read(i: number): Reader {
		return this.d.read(this.get(i));
	}
}

/** known and rare are the lists of a class, and P has the others, of which TAKES tells what each verb can have with it. */
export const known = (c: number) => 2 * c;
export const rare = (c: number) => 2 * c + 1;
const AFTER = 2 * CLASSES.length;
export const P = {
	NOUNS: AFTER,
	ADJECTIVES: AFTER + 1,
	VERBS: AFTER + 2,
	TAKES: AFTER + 3,
	MANNERS: AFTER + 4,
	/** NAMES have their forms from NOM_SG to ABE_SG. */
	NAMES: AFTER + 5,
	GROUPS: AFTER + 6,
	/** SENTENCES is the first of a list for each of LENGTHS. */
	SENTENCES: AFTER + 7,
};
export const LISTS = P.SENTENCES + LENGTHS.length;

/** Random has the places of the lists, and then the lists. */
export class Random {
	private d: Data;

	constructor(b: Uint8Array) {
		this.d = new Data(b);
	}

	list(i: number): List {
		return new List(this.d, this.d.u32(4 * i));
	}
}

/** Drawn is a word that was drawn, and its entry if it has one. */
export interface Drawn {
	word: string;
	id?: number;
}

/** RandomWord is what a page shows of one. page is false of a name, which has none. */
export interface RandomWord {
	word: string;
	def: string;
	page: boolean;
}

/** Part is a part of a sentence. A word has the base form to look it up by, unless it is a name. */
export interface Part {
	text: string;
	lemma: string;
}

/** Slot is where a word goes, in one form that has all the tags. */
interface Slot {
	kind: number;
	group: number;
	needs: number;
	tags: number[];
	endings: Endings;
}

function readSlot(kind: number, r: Reader): Slot {
	const group = kind === GROUP ? r.num() : 0;
	const needs = kind === ACT ? r.num() : 0;
	const tags = Array.from({ length: r.num() / 2 }, () => tagOf(r.num(), r.num()));
	const ends = r.num();
	return { kind, group, needs, tags, endings: { possessive: SUFFIXES[ends % 8], clitic: CLITICS[ends >> 3] } };
}

/**
 * randomWords draws up to n different words of a class, or else nouns,
 * adjectives, verbs and adverbs, those that most know unless hasRare.
 */
export function randomWords({ ix, random }: App, className: string, hasRare: boolean, n: number, seed: bigint): Drawn[] {
	const r = new Rng(seed);
	const one = CLASSES.indexOf(className);
	const out = new Map<string, Drawn>();
	for (let i = 0; i < TRIES && out.size < Math.min(Math.max(n, 1), MOST); i++) {
		// Each class is as likely, as most words are nouns.
		const c = one < 0 ? r.below(4) : one;
		const [common, other] = [random.list(known(c)), random.list(rare(c))];
		const at = r.below(common.length + (hasRare ? other.length : 0));
		const [list, k] = at < common.length ? [common, at] : [other, at - common.length];
		const id = c < OF_ENTRIES ? list.get(k) : undefined;
		const word = id === undefined ? list.read(k).str() : ix.rec(id).lemma;
		if (!out.has(word)) out.set(word, { word, id });
	}
	return [...out.values()];
}

/** randomSentence draws a sentence of a length, or of any. */
export function randomSentence(app: App, length: string, seed: bigint): Part[] {
	const r = new Rng(seed);
	const one = LENGTHS.indexOf(length);
	const lists = (one < 0 ? [...LENGTHS.keys()] : [one]).map((i) => app.random.list(P.SENTENCES + i));
	for (let i = 0; i < TRIES; i++) {
		const list = lists[r.below(lists.length)];
		const parts = fill(app, list.read(r.below(list.length)), r);
		if (parts) return parts;
	}
	return [];
}

/** fill puts words in the places of a sentence, no word twice. */
function fill(app: App, s: Reader, r: Rng): Part[] | undefined {
	const out: Part[] = [];
	const isNew = (p: Part) => !out.some((o) => (p.lemma && o.lemma === p.lemma) || o.text === p.text);
	for (let n = s.num(); n; n--) {
		const kind = s.num();
		if (kind === TEXT) {
			out.push({ text: s.str(), lemma: "" });
			continue;
		}
		const slot = readSlot(kind, s);
		let part: Part | undefined;
		for (let i = 0; i < TRIES && !part; i++) {
			const p = drawWord(app, slot, r);
			if (p && isNew(p)) part = p;
		}
		if (!part) return;
		out.push(part);
	}
	if (!out.length) return;
	out[0].text = upperFirst(out[0].text);
	return out;
}

/** drawWord draws a word for a slot, or none if what it drew does not fit. */
function drawWord({ ix, random }: App, { kind, group, needs, tags, endings }: Slot, r: Rng): Part | undefined {
	const [tag] = tags;
	const anyOf = (i: number) => {
		const all = random.list(i);
		return all.read(r.below(all.length));
	};
	let id: number;
	switch (kind) {
		case NOUN:
			id = random.list(P.NOUNS).draw(r);
			break;
		case ADJECTIVE:
			id = random.list(P.ADJECTIVES).draw(r);
			break;
		case GROUP: {
			const ids = random.list(P.GROUPS).read(group).nums();
			id = ids[r.below(ids.length)];
			break;
		}
		case ACT: {
			const verbs = random.list(P.VERBS);
			const i = r.below(verbs.length);
			if (!suits(random.list(P.TAKES).get(i), needs)) return;
			id = verbs.get(i);
			break;
		}
		case MANNER: {
			const lemma = anyOf(P.MANNERS).str();
			return { text: lemma, lemma };
		}
		default: {
			const text = anyOf(P.NAMES).strs()[tag - F.NOM_SG];
			return text === undefined ? undefined : { text, lemma: "" };
		}
	}
	const all = ix.allForms(id);
	const { lemma } = ix.rec(id);
	const form = all.first(tag);
	if (form === undefined || !tags.every((t) => all.of(t).includes(form))) return;
	if (tag === F.INS_PL && !isSuperlative(form, lemma)) return;
	const text = spell(all, tag, form, endings);
	return text === undefined ? undefined : { text, lemma };
}

/** isSuperlative is true if the plural "in" form of an adjective is also its superlative, as "suurin" but not "vanhoin". */
function isSuperlative(form: string, lemma: string): boolean {
	return !((lemma.endsWith("a") && form.endsWith("oin")) || lemma.endsWith("is") || lemma === "pitkä" || lemma === "hyvä");
}
