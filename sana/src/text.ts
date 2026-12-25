/** The helpers of engine/src/text.rs. */

const SPACE = /^\p{White_Space}$/u;
/** ODD are the letters that toLowerCase writes as two or by their place, and the hyphens that norm makes plain. */
const ODD = /[\u0130\u03a3\u2010\u2011]/;
const lowered = new Map<string, string>();

/** lower maps a letter to one lower case letter. */
export function lower(c: string): string {
	let l = lowered.get(c);
	if (l === undefined) lowered.set(c, (l = first(c.toLowerCase())));
	return l;
}

/** upper maps a letter to one upper case letter, or to itself if it would take many. */
function upper(c: string): string {
	const u = c.toUpperCase();
	return first(u) === u ? u : c;
}

export function upperAll(s: string): string {
	return Array.from(s, upper).join("");
}

/** lowerAll is lower for each letter. */
export function lowerAll(s: string): string {
	return ODD.test(s) ? Array.from(s, lower).join("") : s.toLowerCase();
}

/** norm is the form words are looked up in: trimmed, in lower case and with plain hyphens. */
export function norm(s: string): string {
	return lowerAll(trim(s)).replace(/[\u2010\u2011]/g, "-");
}

/** trim takes off what Unicode calls white space. */
export function trim(s: string): string {
	let [from, to] = [0, s.length];
	while (from < to && SPACE.test(s[from])) from++;
	while (to > from && SPACE.test(s[to - 1])) to--;
	return s.slice(from, to);
}

function isPaired(s: string): boolean {
	return /[\ud800-\udbff]/.test(s);
}

export function runes(s: string): number {
	return isPaired(s) ? Array.from(s).length : s.length;
}

/** bytes is the length of s in UTF-8. */
export function bytes(s: string): number {
	return Buffer.byteLength(s);
}

export function take(s: string, n: number): string {
	return isPaired(s) ? Array.from(s).slice(0, n).join("") : s.slice(0, n);
}

/** strip drops the last n characters. */
export function strip(s: string, n: number): string {
	return take(s, Math.max(0, runes(s) - n));
}

export function first(s: string): string {
	return take(s, 1);
}

export function last(s: string): string {
	return s.slice(strip(s, 1).length);
}

export const isAlphabetic = (c: string) => /^\p{Alphabetic}/u.test(c);
export const isAlphanumeric = (c: string) => /^[\p{Alphabetic}\p{N}]/u.test(c);
export const startsUpper = (s: string) => /^\p{Uppercase}/u.test(s);
export const hasUpper = (s: string) => /\p{Uppercase}/u.test(s);
export const allLower = (s: string) => /^\p{Lowercase}*$/u.test(s);

export function upperFirst(s: string): string {
	const c = first(s);
	return c && upper(c) + s.slice(c.length);
}

export function lowerFirst(s: string): string {
	const c = first(s);
	return c && lower(c) + s.slice(c.length);
}

/** pieces splits s at what sep matches, without the empty ones. */
export function pieces(s: string, sep: RegExp): string[] {
	return s.split(sep).filter((w) => w);
}

/** spaced splits s at white space. */
export function spaced(s: string): string[] {
	return pieces(s, /\p{White_Space}+/u);
}

/** lines splits a text as Rust does. */
export function lines(s: string): string[] {
	const out = s.split(/\r?\n/);
	if (!out[out.length - 1]) out.pop();
	return out;
}

export function trimHyphens(s: string): string {
	return s.startsWith("-") || s.endsWith("-") ? s.replace(/^-+|-+$/g, "") : s;
}

export function tokens(s: string): string[] {
	const out = [];
	for (const w of s.match(/[\p{Alphabetic}-]+/gu) ?? []) {
		const bare = trimHyphens(w);
		if (bare) out.push(norm(bare));
	}
	return out;
}

/** words gives where each word of a text starts and ends. */
export function words(text: string): [number, number][] {
	const out: [number, number][] = [];
	for (const m of text.matchAll(/\p{Alphabetic}[\p{Alphabetic}-]*/gu)) out.push([m.index, m.index + m[0].replace(/-+$/, "").length]);
	return out;
}

/** matchCase writes s in the case of the original word. */
export function matchCase(original: string, s: string): string {
	const letters = original.match(/\p{Alphabetic}/gu)?.length ?? 0;
	if (letters > 1 && !/\p{Lowercase}/u.test(original)) return upperAll(s);
	return startsUpper(original) ? upperFirst(s) : s;
}

/** short cuts s to at most n characters, at a space. */
export function short(s: string, n: number): string {
	const c = take(s, n);
	if (c.length === s.length) return s;
	const at = c.lastIndexOf(" ");
	return (at < 0 ? c : c.slice(0, at)).replace(/[,;: ]+$/, "") + "…";
}

export function unique<T>(v: Iterable<T>): T[] {
	return [...new Set(v)];
}

/** order compares strings by their bytes in UTF-8, as the engine does. */
export function order(a: string, b: string): number {
	const n = Math.min(a.length, b.length);
	for (let i = 0; i < n; i++) {
		const x = a.charCodeAt(i);
		const y = b.charCodeAt(i);
		if (x !== y) return place(x) - place(y);
	}
	return a.length - b.length;
}

/** place puts surrogates after the rest, as what they stand for comes last. */
function place(c: number): number {
	return c < 0xd800 ? c : c < 0xe000 ? c + 0x2000 : c - 0x800;
}

/** sorted gives the entries of a map in the order of their keys. */
export function sorted<V>(m: Map<string, V>): [string, V][] {
	return [...m].sort((a, b) => order(a[0], b[0]));
}

/** partition finds the first place where before is not true, in a list where it is first true and then not. */
export function partition(n: number, before: (i: number) => boolean): number {
	let [lo, hi] = [0, n];
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (before(mid)) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

/** grouped adds v to the list that m has for k. */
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

export function range(n: number): number[] {
	return Array.from({ length: n }, (_, i) => i);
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
