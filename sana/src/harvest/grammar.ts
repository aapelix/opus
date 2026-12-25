/** Learns where in a sentence each class of word stands, to tell apart words that are written the same. */

import { ABBR, ADJ, ADV, CONJ, F, INTERJ, NEG, NUM, POSTP, PREP, PRON, SUBST, VERB, caseOf, formOf, type Index } from "../engine.ts";
import { add, first, isAlphabetic, isAlphanumeric, norm, startsUpper, trimHyphens, unique } from "../text.ts";

const NOUN = 1;
const ADJECTIVE = 2;
const ACTION = 4;
const NUMBER = 8;
const PARTICLE = 16;
const CLASSES = [
	[NOUN, SUBST | ABBR],
	[ADJECTIVE, ADJ],
	[ACTION, VERB | NEG],
	[NUMBER, NUM],
	[PARTICLE, ADV | INTERJ | PRON | CONJ | PREP | POSTP],
];

/** LEAD is how much better the best class must be than the next. */
const LEAD = 3;
/** SEEN is how often a form must have been read to be judged. */
const SEEN = 150;

export function classes(pos: number): number {
	return CLASSES.reduce((all, [c, some]) => all | (pos & some ? c : 0), 0);
}

/** A shape is what stands in a place, by its number. The names of others come after these. */
const START = 0;
const END = 1;
const COMMA = 2;
const UNKNOWN = 3;
const NAME = 4;
const DIGITS = 5;
const FIRST = 10;
/** SHAPES is more than there are shapes. */
const SHAPES = 2 ** 20;

interface Reading {
	id: number;
	class: number;
	form: number;
}

interface Word {
	shape: number;
	readings: Reading[];
}

export interface Entry {
	id: number;
	classes: number;
}

const { fround } = Math;
/** ln is that of a number in 32 bits, as the maths here all is. */
export const ln = (x: number) => fround(Math.log(x));

const isNumeric = (w: string) => /^\p{N}/u.test(w);

/** pieces gives the words and the marks between them. */
function pieces(text: string): string[] {
	const all = text.match(/[\p{Alphabetic}\p{N}-]+|[,;:()–—.!?"”]/gu) ?? [];
	return all.map(trimHyphens).filter((s) => s);
}

export class Grammar {
	private ix: Index;
	private names = new Map<string, number>();
	private words = new Map<string, Word>();
	/** seen counts the shapes at each of the four places around a form. */
	private seen = new Map<number, number>();
	private total = new Map<number, number>();

	constructor(ix: Index) {
		this.ix = ix;
	}

	private name(s: string): number {
		let n = this.names.get(s);
		if (n === undefined) this.names.set(s, (n = this.names.size + FIRST));
		return n;
	}

	private word(w: string): Word {
		const key = norm(w);
		let x = this.words.get(key);
		if (!x) this.words.set(key, (x = this.parse(key)));
		return x;
	}

	private parse(key: string): Word {
		const parts: string[] = [];
		const all = this.ix.analyse(key);
		const readings = all.map(({ id, tags, possessive }) => {
			const { lemma, pos } = this.ix.rec(id);
			const form = `${unique([...tags].sort((a, b) => a - b)).join("/")}${possessive && "+own"}`;
			const own = classes(pos);
			parts.push(`${own} ${form}`);
			const isOrdinal = (/s$/.test(lemma) && !/yks$/.test(lemma) && lemma !== "kaks") || /(?:nen|ka)$/.test(lemma);
			return { id, class: own === NUMBER && isOrdinal ? 0 : own, form: this.name(form) };
		});
		const some = unique(parts.sort());
		let shape = UNKNOWN;
		if (all.some((a) => this.ix.isEmpty(a.id))) shape = this.name(key);
		else if (some.length >= 1 && some.length <= 3) shape = this.name(some.join("|"));
		return { shape, readings };
	}

	private shape(p: string[], at: number): number {
		if (at < 0) return START;
		if (at >= p.length) return END;
		const w = p[at];
		if (/^[.!?]/.test(w)) return END;
		if (!isAlphanumeric(w)) return COMMA;
		if (isNumeric(w)) return DIGITS;
		return at > 0 && startsUpper(w) ? NAME : this.word(w).shape;
	}

	private around(p: string[], at: number): number[] {
		return [at - 2, at - 1, at + 1, at + 2].map((i) => this.shape(p, i));
	}

	/** place is the number of a shape at one of the places around a form. */
	private place(own: number, form: number, place: number, shape: number): number {
		return ((own * SHAPES + form) * 4 + place) * SHAPES + shape;
	}

	/** read learns from the words that can only be read in one way. */
	read(text: string): void {
		const p = pieces(text);
		for (const [at, w] of p.entries()) {
			if (!isAlphabetic(w) || (at > 0 && startsUpper(w))) continue;
			const { readings } = this.word(w);
			if (!readings.length) continue;
			const { class: own, form } = readings[0];
			if (!CLASSES.some(([c]) => c === own) || readings.some((x) => x.class !== own || x.form !== form)) continue;
			for (const [i, s] of this.around(p, at).entries()) add(this.seen, this.place(own, form, i, s));
			add(this.total, own * SHAPES + form);
		}
	}

	/** score is how likely a form of a class is between these shapes, if enough have been read. */
	private score(own: number, form: number, around: number[]): number | undefined {
		const total = this.total.get(own * SHAPES + form) ?? 0;
		if (total < SEEN) return;
		let s = 0;
		for (const [i, weight] of [0.5, 1, 1, 0.5].entries()) {
			const n = this.seen.get(this.place(own, form, i, around[i])) ?? 0;
			s = fround(s + fround(weight * ln(fround(fround(n + fround(0.3)) / fround(total + 300)))));
		}
		return s;
	}

	/** class tells what surface is in the text, if it is clear. */
	class(text: string, surface: string, entries: Entry[]): number | undefined {
		const p = pieces(text);
		const at = p.findIndex((w) => norm(w) === surface);
		if (at < 0) return;
		const around = this.around(p, at);
		const { readings } = this.word(surface);
		const scores: [number, number][] = [];
		for (const [own] of CLASSES) {
			const some = entries.filter((e) => e.classes & own).flatMap((e) => readings.find((r) => r.id === e.id) ?? []);
			const all = some.map((r) => this.score(own, r.form, around));
			if (all.some((s) => s === undefined)) return;
			if (all.length) scores.push([Math.max(...(all as number[])), own]);
		}
		scores.sort((a, b) => b[0] - a[0]);
		const [best, next] = scores;
		if (!next) return best?.[1];
		if (fround(best[0] - next[0]) < LEAD) return;
		const isClear = !scores.some((s) => s[1] === NUMBER) || (best[1] === NUMBER) === this.isCounted(p, at);
		return isClear ? best[1] : undefined;
	}

	/** isCounted is true if a number stands here: next to another, or before what it counts. */
	private isCounted(p: string[], at: number): boolean {
		const isNumber = (w: string) => isNumeric(first(w)) || this.ix.lookup(w).some((id) => this.ix.rec(id).pos & NUM);
		const isPartitive = (w: string) => this.ix.analyse(w).some((a) => a.tags.some((t) => [formOf(t), caseOf(t)].includes(F.PAR_SG)));
		const next = p[at + 1];
		return (next !== undefined && (isPartitive(next) || isNumber(next))) || (at > 0 && isNumber(p[at - 1]));
	}
}
