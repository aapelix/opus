/** Gives each word a vector. All the maths is in 32 bits, as the vectors are. */

import { ln } from "./grammar.ts";
import type { Bag } from "./lemmas.ts";

const DIM = 128;
const EPOCHS = 4;
const CONTEXTS = 5;
const NEGATIVES = 5;

const f = Math.fround;

export type Vector = Float32Array;

/** Random is xorshift64*, in two halves of 32 bits. */
class Random {
	private hi = 0x9e3779b9 | 0;
	private lo = 0x7f4a7c15 | 0;

	next(): number {
		let { hi, lo } = this;
		hi ^= (hi << 13) | (lo >>> 19);
		lo ^= lo << 13;
		lo ^= (lo >>> 7) | (hi << 25);
		hi ^= hi >>> 7;
		hi ^= (hi << 17) | (lo >>> 15);
		lo ^= lo << 17;
		[this.hi, this.lo] = [hi, lo];
		const TIMES = [0x2545f491, 0x4f6cdd1d];
		const high = Math.floor(((lo >>> 16) * TIMES[1] + Math.floor(((lo & 0xffff) * TIMES[1]) / 65536)) / 65536);
		return (high + Math.imul(lo, TIMES[0]) + Math.imul(hi, TIMES[1])) >>> 0;
	}

	below(n: number): number {
		const r = this.next();
		return Math.floor(((r >>> 16) * n + Math.floor(((r & 0xffff) * n) / 65536)) / 65536);
	}

	unit(): number {
		return f(f(this.next()) / 2 ** 32);
	}
}

/** dot multiplies the vectors that start at i in a and at k in b. */
function dotAt(a: Vector, i: number, b: Vector, k: number): number {
	let [s0, s1, s2, s3] = [f(0), f(0), f(0), f(0)];
	let [s4, s5, s6, s7] = [f(0), f(0), f(0), f(0)];
	for (const end = i + DIM; i < end; i += 8, k += 8) {
		s0 = f(s0 + f(a[i] * b[k]));
		s1 = f(s1 + f(a[i + 1] * b[k + 1]));
		s2 = f(s2 + f(a[i + 2] * b[k + 2]));
		s3 = f(s3 + f(a[i + 3] * b[k + 3]));
		s4 = f(s4 + f(a[i + 4] * b[k + 4]));
		s5 = f(s5 + f(a[i + 5] * b[k + 5]));
		s6 = f(s6 + f(a[i + 6] * b[k + 6]));
		s7 = f(s7 + f(a[i + 7] * b[k + 7]));
	}
	return f(f(f(f(f(f(f(s0 + s1) + s2) + s3) + s4) + s5) + s6) + s7);
}

export const dot = (a: Vector, b: Vector) => dotAt(a, 0, b, 0);

export function sigmoid(x: number): number {
	return f(1 / f(1 + f(Math.exp(-x))));
}

/** unit makes the vector at i as long as one. */
function unit(v: Vector, i = 0): void {
	let n = f(0);
	for (let d = i; d < i + DIM; d++) n = f(n + f(v[d] * v[d]));
	n = f(Math.sqrt(n));
	if (n > 0) for (let d = i; d < i + DIM; d++) v[d] /= n;
}

function sum32(v: Iterable<number>): number {
	let s = 0;
	for (const x of v) s = f(s + x);
	return s;
}

/** Space has a vector for each word, and how rare it is. */
export class Space {
	readonly rare: Float32Array;
	readonly of: Vector[];

	/** The space makes words that share sentences point the same way. */
	constructor(n: number, bags: Bag[]) {
		const count = new Float32Array(n);
		for (const b of bags) for (const w of b) count[w]++;
		const total = ln(bags.length);
		this.rare = count.map((d) => (d > 0 ? Math.max(f(f(total - ln(d)) - 2.5), 0) : 0));
		const all = train(n, bags, count);
		center(all, count);
		this.of = Array.from({ length: n }, (_, w) => all.subarray(w * DIM, (w + 1) * DIM));
	}

	/** tells is true of words rare enough to tell of what a text is about. */
	tells(w: number): boolean {
		return this.rare[w] > 2;
	}

	mean(bag: Bag, skip: number): Vector {
		const out = new Float32Array(DIM);
		for (const w of bag) {
			if (w === skip) continue;
			const [v, much] = [this.of[w], this.rare[w]];
			for (let d = 0; d < DIM; d++) out[d] += f(v[d] * much);
		}
		unit(out);
		return out;
	}
}

/** noiseOf has each word as often as it is drawn to be told apart from. */
function noiseOf(count: Float32Array): Int32Array {
	const often = count.map((d) => d ** 0.75);
	const smooth = sum32(often);
	const share = Array.from(often, (x) => Math.ceil(f(f(x / smooth) * 4e6)));
	const out = new Int32Array(share.reduce((a, b) => a + b, 0));
	let at = 0;
	share.forEach((n, w) => out.fill(w, at, (at += n)));
	return out;
}

function train(n: number, bags: Bag[], count: Float32Array): Vector {
	const total = sum32(count);
	const keep = count.map((d) => Math.min(f(Math.sqrt(f(f(f(1e-4) * total) / Math.max(d, 1)))), 1));
	const noise = noiseOf(count);
	const r = new Random();
	const of = new Float32Array(n * DIM);
	for (let i = 0; i < of.length; i++) of[i] = f(r.unit() - 0.5) / DIM;
	const out = new Float32Array(n * DIM);
	const step = new Float32Array(DIM);
	const steps = f(EPOCHS * bags.length);

	/** learn moves the word at v towards y, if it is right, and else away from it. */
	const learn = (v: number, y: number, isRight: boolean, rate: number) => {
		const o = y * DIM;
		const g = f(rate * f(Number(isRight) - sigmoid(dotAt(of, v, out, o))));
		for (let d = 0; d < DIM; d++) {
			const was = out[o + d];
			step[d] = f(step[d] + f(g * was));
			out[o + d] = f(was + f(g * of[v + d]));
		}
	};
	for (let i = 0; i < EPOCHS * bags.length; i++) {
		const rate = f(f(0.03) * Math.max(f(1 - f(f(i) / steps)), f(0.01)));
		const left = bags[i % bags.length].filter((w) => r.unit() < keep[w]);
		for (const [x, w] of left.entries()) {
			const v = w * DIM;
			for (let c = Math.min(CONTEXTS, left.length - 1); c > 0; c--) {
				const at = r.below(left.length - 1);
				const y = left[at + Number(at >= x)];
				step.fill(0);
				learn(v, y, true, rate);
				for (let k = 0; k < NEGATIVES; k++) {
					const other = noise[r.below(noise.length)];
					if (other !== y) learn(v, other, false, rate);
				}
				for (let d = 0; d < DIM; d++) of[v + d] += step[d];
			}
		}
	}
	return of;
}

/** center takes off what all words have in common, which tells nothing. */
function center(of: Vector, count: Float32Array): void {
	const n = f(count.length);
	const mean = new Float32Array(DIM);
	for (let w = 0; w < count.length; w++) {
		const v = w * DIM;
		unit(of, v);
		if (count[w] < 3) of.fill(0, v, v + DIM);
		for (let d = 0; d < DIM; d++) mean[d] += f(of[v + d] / n);
	}
	unit(mean);
	for (let w = 0; w < count.length; w++) {
		const v = w * DIM;
		const much = dotAt(of, v, mean, 0);
		for (let d = 0; d < DIM; d++) of[v + d] -= f(much * mean[d]);
		unit(of, v);
	}
}
