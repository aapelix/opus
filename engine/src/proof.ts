/** Proofreads a text: its spelling, punctuation and grammar. */

import { unpacked } from "./data.ts";
import { Index } from "./dict.ts";
import { grammar } from "./grammar.ts";
import { marks } from "./marks.ts";
import { check, type Issue } from "./spell.ts";
import { Words } from "./words.ts";

/** Proofreader works on its own, in a browser. */
export class Proofreader {
	private ix: Index;
	private words: Words;

	/** b is spell.bin. */
	constructor(b: Uint8Array) {
		const [entries, postings, forms, weights] = unpacked(b, 4);
		this.ix = new Index([entries, postings, forms, new Uint8Array()]);
		this.words = new Words(weights, this.ix.n);
	}

	proof(text: string): Issue[] {
		return proof(this.ix, this.words, text);
	}
}

/** proof gives the issues of a text in order. Words of a wrong phrase are no typos of their own. */
export function proof(ix: Index, words: Words, text: string): Issue[] {
	const found = grammar(ix, words, text);
	const isIn = (i: Issue) => found.some((p) => p.kind === "words" && p.start <= i.start && i.end <= p.end);
	return [...check(ix, words, text).filter((i) => !isIn(i)), ...found, ...marks(text)].sort((a, b) => a.start - b.start || a.end - b.end);
}
