/** The example sentences, by lemma. */

import type { Blob } from "./blob.ts";
import { norm, order, partition, range } from "./text.ts";

export interface Ex {
	text: string;
	original: string;
	source: string;
	url: string;
}

const FIRST = 16;

/** Examples have the lemmas in memory. */
export class Examples {
	private b: Blob;
	private n: number;
	private keys: number;
	private lemmas: number;
	private places: number;

	constructor(b: Blob) {
		this.b = b;
		this.n = b.hot.u32(0);
		this.keys = FIRST + 4 * (this.n + 1);
		this.lemmas = b.hot.u32(12);
		this.places = this.lemmas + 4 * this.n;
	}

	private first(l: number): number {
		return this.b.hot.u32(FIRST + 4 * l);
	}

	/** range gives where the examples of a lemma start and end. */
	private range(lemma: string): [number, number] {
		const { hot } = this.b;
		const k = norm(lemma);
		const key = (i: number) => hot.read(hot.u32(this.keys + 4 * i)).str();
		const l = partition(this.n, (i) => order(key(i), k) < 0);
		return l === this.n || key(l) !== k ? [0, 0] : [this.first(l), this.first(l + 1)];
	}

	count(lemma: string): number {
		const [from, to] = this.range(lemma);
		return to - from;
	}

	/** get gives example i. */
	async get(i: number): Promise<Ex> {
		const r = await this.b.span(this.places, i);
		return { text: r.str(), original: r.str(), source: r.str(), url: r.str() };
	}

	of(lemma: string): Promise<Ex[]> {
		return Promise.all(range(...this.range(lemma)).map((i) => this.get(i)));
	}

	async lemmaOf(i: number): Promise<string> {
		const l = partition(this.n, (l) => this.first(l) <= i) - 1;
		const [at] = await this.b.u32s(this.lemmas + 4 * l, 1);
		return this.b.str(at);
	}
}
