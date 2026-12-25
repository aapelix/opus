/** Gives words as the numbers of their entries, one for each lemma. */

import type { Index } from "../engine.ts";
import { norm, partition, runes, tokens } from "../text.ts";
import { resolve } from "./old.ts";

/** Bag is the words of a text by their numbers, in order. */
export type Bag = number[];

const NEAR = 3;

export function bagOf(v: Iterable<number>): Bag {
	return [...new Set(v)].sort((a, b) => a - b);
}

export function has(bag: Bag, w: number): boolean {
	return bag[partition(bag.length, (i) => bag[i] < w)] === w;
}

/** splitCompound finds the fewest words, of four letters or more, that make w. */
export function splitCompound(ix: Index, w: string): string[] {
	const LEAST = 4;
	const isKnown = (s: string) => ix.lookup(s).length > 0;
	if (!w || isKnown(w)) return [];
	const hyphen = w.lastIndexOf("-");
	if (hyphen >= 0) {
		const end = w.slice(hyphen + 1);
		if (runes(end) < LEAST) return [];
		return isKnown(end) ? [end] : splitCompound(ix, end);
	}
	const c = Array.from(w);
	const best: ([number, number] | undefined)[] = [[0, 0]];
	for (let i = LEAST; i <= c.length; i++) {
		for (let k = 0; k <= i - LEAST; k++) {
			const parts = best[k] && best[k]![0] + 1;
			if (parts && parts < (best[i]?.[0] ?? Infinity) && isKnown(c.slice(k, i).join(""))) best[i] = [parts, k];
		}
	}
	const out: string[] = [];
	for (let i = c.length; i > 0 && best[i]; i = best[i]![1]) out.unshift(c.slice(best[i]![1], i).join(""));
	return out;
}

export class Lemmas {
	readonly ix: Index;
	private first: number[];
	private kept = new Map<string, Bag>();

	constructor(ix: Index) {
		this.ix = ix;
		const by = new Map<string, number>();
		this.first = Array.from(ix.all(), ([id, { lemma }]) => {
			const key = norm(lemma);
			if (!by.has(key)) by.set(key, id);
			return by.get(key)!;
		});
	}

	private of(w: string): Bag {
		let v = this.kept.get(w);
		if (v) return v;
		let ids = resolve(this.ix, w);
		if (!ids.length) ids = splitCompound(this.ix, w).flatMap((p) => this.ix.lookup(p));
		v = bagOf(ids.map((id) => this.first[id]));
		if (v.length > 4) v = [];
		this.kept.set(w, v);
		return v;
	}

	bag(text: string): Bag {
		return bagOf(tokens(text).flatMap((t) => this.of(t)));
	}

	/** near is the bag of the words next to target. */
	near(target: number, text: string): Bag {
		const ids = tokens(text).map((t) => this.of(t));
		const at = ids.findIndex((v) => v.includes(target));
		if (at < 0) return [];
		const some = ids.slice(Math.max(0, at - NEAR), at + NEAR + 1).flat();
		return bagOf(some.filter((w) => w !== target));
	}
}
