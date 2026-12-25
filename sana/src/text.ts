/** Helpers for text and lists, on top of those of the engine. */

import { order } from "../../engine/src/text.ts";

export * from "../../engine/src/text.ts";

export const isAlphanumeric = (c: string) => /^[\p{Alphabetic}\p{N}]/u.test(c);
export const allLower = (s: string) => /^\p{Lowercase}*$/u.test(s);

/** lines splits a text into its lines. An empty last one is none. */
export function lines(s: string): string[] {
	const out = s.split(/\r?\n/);
	if (!out[out.length - 1]) out.pop();
	return out;
}

/** sorted gives the entries of a map in the order of their keys. */
export function sorted<V>(m: Map<string, V>): [string, V][] {
	return [...m].sort((a, b) => order(a[0], b[0]));
}

/** group adds v to the list that m has for k. */
export function group<K, V>(m: Map<K, V[]>, k: K, v: V): void {
	const same = m.get(k);
	if (same) same.push(v);
	else m.set(k, [v]);
}

export function add<K>(m: Map<K, number>, k: K, n = 1): void {
	m.set(k, (m.get(k) ?? 0) + n);
}

export function sum(v: Iterable<number>): number {
	let n = 0;
	for (const x of v) n += x;
	return n;
}

/** distinct joins lists of numbers in order, without those that repeat. */
export function distinct(all: Float64Array[]): Float64Array {
	const out = new Float64Array(all.reduce((n, v) => n + v.length, 0));
	let at = 0;
	for (const v of all) {
		out.set(v, at);
		at += v.length;
	}
	out.sort();
	return out.filter((n, i) => n !== out[i - 1]);
}
