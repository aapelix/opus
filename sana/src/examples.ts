/** The example sentences, from examples.jsonl to examples.bin. */

import { Writer, lines, type Shared } from "./files.ts";
import { group, norm, sorted } from "./text.ts";

export interface Ex {
	lemma: string;
	text: string;
	original: string;
	source: string;
	url: string;
	/** sense is the key of a meaning. */
	sense: string;
}

/** Rows says where the examples are: those of keys[i] are from first[i] to first[i + 1], and places has the start and end of each. */
export interface Rows {
	file: Shared;
	keys: string[];
	first: number[];
	places: Uint32Array;
}

export function fromOldBooks(source: string): boolean {
	return source.startsWith("Elias Lönnrot") || source.startsWith("Raamattu 1776");
}

/** Examples are in the order of their lemmas. */
export class Examples {
	rows: Rows;
	private file: Buffer;
	private groups: Map<string, number> | undefined;

	constructor(rows: Rows) {
		this.rows = rows;
		this.file = Buffer.from(rows.file);
	}

	static read(file: Shared): Examples {
		const by = new Map<string, number[]>();
		let at = 0;
		const b = Buffer.from(file);
		for (const line of lines(file)) {
			while (b[at] === 10) at++;
			const end = at + Buffer.byteLength(line);
			const same = norm((JSON.parse(line) as Ex).lemma);
			group(by, same, at);
			group(by, same, end);
			at = end + 1;
		}
		const all = sorted(by);
		const first = [0];
		for (const [, v] of all) first.push(first[first.length - 1] + v.length / 2);
		const places = new Uint32Array(new SharedArrayBuffer(8 * first[all.length]));
		all.forEach(([, v], i) => places.set(v, 2 * first[i]));
		return new Examples({ file, keys: all.map((x) => x[0]), first, places });
	}

	/** bare is what another thread needs to read the examples by their numbers alone. */
	get bare(): Rows {
		return { ...this.rows, keys: [], first: [] };
	}

	get n(): number {
		return this.rows.places.length / 2;
	}

	at(i: number): Ex {
		const { places } = this.rows;
		return { original: "", url: "", sense: "", ...JSON.parse(this.file.toString("utf8", places[2 * i], places[2 * i + 1])) };
	}

	*all(from = 0, to = this.n): Generator<Ex> {
		for (let i = from; i < to; i++) yield this.at(i);
	}

	/** span tells where the examples of a lemma are. */
	span(lemma: string): [number, number] {
		this.groups ??= new Map(this.rows.keys.map((key, i) => [key, i]));
		const i = this.groups.get(norm(lemma));
		return i === undefined ? [0, 0] : [this.rows.first[i], this.rows.first[i + 1]];
	}

	of(lemma: string): Ex[] {
		return [...this.all(...this.span(lemma))];
	}

	count(lemma: string): number {
		const [from, to] = this.span(lemma);
		return to - from;
	}

	/** write lays out examples.bin and tells how much of its start is hot. */
	write(): [Buffer, number] {
		const { keys, first } = this.rows;
		const w = new Writer();
		const head = w.reserve(4);
		const firsts = w.reserve(keys.length + 1);
		const names = w.reserve(keys.length);
		first.forEach((n, i) => w.put(firsts + 4 * i, n));
		keys.forEach((key, i) => {
			w.mark(names + 4 * i);
			w.str(key);
		});
		const hot = w.at;
		const lemmas = w.reserve(keys.length);
		[keys.length, this.n, hot, lemmas].forEach((n, i) => w.put(head + 4 * i, n));
		const places = w.reserve(this.n + 1);
		first.slice(0, -1).forEach((n, i) => {
			w.mark(lemmas + 4 * i);
			w.str(this.at(n).lemma);
		});
		for (let i = 0; i < this.n; i++) {
			const x = this.at(i);
			w.mark(places + 4 * i);
			for (const s of [x.text, x.original, x.source, x.url, x.sense]) w.str(s);
		}
		w.mark(places + 4 * this.n);
		return [w.done(), hot];
	}
}
