/** ODD are the letters that toLowerCase writes as two or by their place. */
const ODD = /[\u0130\u03a3]/;
const HYPHENS = /[\u2010\u2011]/g;
const PAIRED = /[\ud800-\udbff]/;
const SPACE = /^\p{White_Space}$/u;
const WORDS = /\p{Alphabetic}[\p{Alphabetic}-]*/gu;
const lowered = new Map<string, string>();

const isHigh = (c: number) => (c & 0xfc00) === 0xd800;
const isLow = (c: number) => (c & 0xfc00) === 0xdc00;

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

/** isPlain is true of most words: norm leaves them as they are. */
function isPlain(s: string): boolean {
	const n = s.length;
	for (let i = 0; i < n; i++) {
		const c = s.charCodeAt(i);
		if (c >= 97 && c <= 122) continue;
		if (c > 0x7f ? c < 0xdf || c > 0xff : (c >= 65 && c <= 90) || (c <= 32 && (i === 0 || i === n - 1))) return false;
	}
	return true;
}

/** norm is the form words are looked up in: trimmed, in lower case and with plain hyphens. */
export function norm(s: string): string {
	return isPlain(s) ? s : lowerAll(trim(s)).replace(HYPHENS, "-");
}

/** trim takes off what Unicode calls white space. */
export function trim(s: string): string {
	let from = 0;
	while (from < s.length && SPACE.test(s[from])) from++;
	return trimSpace(s.slice(from));
}

/** trimSpace takes the white space off the end of s. */
export function trimSpace(s: string): string {
	let to = s.length;
	while (to > 0 && SPACE.test(s[to - 1])) to--;
	return s.slice(0, to);
}

/** runes counts characters, not what JavaScript counts. */
export function runes(s: string): number {
	return PAIRED.test(s) ? Array.from(s).length : s.length;
}

/** bytes is the length of s in UTF-8. */
export function bytes(s: string): number {
	let n = s.length;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c > 0x7f) n += c < 0x800 || isHigh(c) || isLow(c) ? 1 : 2;
	}
	return n;
}

export function take(s: string, n: number): string {
	let at = 0;
	for (; n > 0 && at < s.length; n--) at += isHigh(s.charCodeAt(at)) ? 2 : 1;
	return at < s.length ? s.slice(0, at) : s;
}

/** strip drops the last n characters. */
export function strip(s: string, n: number): string {
	let end = s.length;
	for (; n > 0 && end > 0; n--) end -= end > 1 && isLow(s.charCodeAt(end - 1)) ? 2 : 1;
	return s.slice(0, end);
}

/** tail gives the last n characters. */
export function tail(s: string, n: number): string {
	return s.slice(strip(s, n).length);
}

export const first = (s: string) => take(s, 1);
export const last = (s: string) => tail(s, 1);

/** before gives what is left of s without an ending, if it has it. */
export function before(s: string, ending: string): string | undefined {
	return s.endsWith(ending) ? s.slice(0, s.length - ending.length) : undefined;
}

export const isAlphabetic = (c: string) => /^\p{Alphabetic}/u.test(c);
export const startsUpper = (s: string) => /^\p{Uppercase}/u.test(s);
export const hasUpper = (s: string) => /\p{Uppercase}/u.test(s);
export const hasSpace = (s: string) => /\p{White_Space}/u.test(s);

export function upperFirst(s: string): string {
	const c = first(s);
	return c && upper(c) + s.slice(c.length);
}

export function lowerFirst(s: string): string {
	const c = first(s);
	return c && lower(c) + s.slice(c.length);
}

/** afterFirst is s without its first character. */
export const afterFirst = (s: string) => s.slice(first(s).length);

/** pieces splits s at what sep matches, without the empty ones. */
export function pieces(s: string, sep: RegExp): string[] {
	return s.split(sep).filter((w) => w);
}

/** spaced splits s at white space. */
export function spaced(s: string): string[] {
	return pieces(s, /\p{White_Space}+/u);
}

export function trimHyphens(s: string): string {
	return trimEnd(s.replace(/^-+/, ""));
}

/** trimEnd takes the hyphens off the end of s. */
export function trimEnd(s: string): string {
	let to = s.length;
	while (to > 0 && s[to - 1] === "-") to--;
	return s.slice(0, to);
}

/** Span is where something starts and ends. */
export type Span = [number, number];

/** words gives where each word of a text starts and ends. */
export function words(text: string): Span[] {
	return Array.from(text.matchAll(WORDS), (m) => [m.index, m.index + trimEnd(m[0]).length]);
}

export function tokens(s: string): string[] {
	return s.match(WORDS)?.map((w) => norm(trimEnd(w))) ?? [];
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
	return `${(at < 0 ? c : c.slice(0, at)).replace(/[,;: ]+$/, "")}…`;
}

export function unique<T>(v: Iterable<T>): T[] {
	return [...new Set(v)];
}

/** range lists the numbers from one to another. */
export function range(from: number, to: number): number[] {
	return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
}

/** order compares strings by their characters, as they are in the files. */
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

/** partition finds the first place where before is not true, in a list where it is first true and then not. */
export function partition(n: number, isBefore: (i: number) => boolean): number {
	let [lo, hi] = [0, n];
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (isBefore(mid)) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

/** sentences cuts a text after each full stop and line, with the space that follows. */
export function sentences(text: string): string[] {
	const out: string[] = [];
	let from = 0;
	for (const { 0: end, index } of text.matchAll(/[\n.!?…]/g)) {
		if (index < from) continue;
		const at = index + 1;
		const [gap] = text.slice(at).match(/^\p{White_Space}*/u)!;
		const to = at + gap.length;
		const isGoingOn = (!gap && to < text.length) || /^[\p{Lowercase}\d]/u.test(text.slice(to, to + 2));
		if (end !== "\n" && !gap.includes("\n") && isGoingOn) continue;
		out.push(text.slice(from, to));
		from = to;
	}
	if (from < text.length) out.push(text.slice(from));
	return out;
}

/** hash is FNV-1a over the UTF-8 of s. */
export function hash(s: string): number {
	let h = 0x811c9dc5;
	const add = (b: number) => (h = Math.imul(h ^ b, 0x01000193));
	for (const char of s) {
		const c = char.codePointAt(0)!;
		if (c < 0x80) add(c);
		else {
			if (c < 0x800) add(0xc0 | (c >> 6));
			else {
				if (c < 0x10000) add(0xe0 | (c >> 12));
				else {
					add(0xf0 | (c >> 18));
					add(0x80 | ((c >> 12) & 0x3f));
				}
				add(0x80 | ((c >> 6) & 0x3f));
			}
			add(0x80 | (c & 0x3f));
		}
	}
	return h >>> 0;
}

/** Kept remembers so many answers, and forgets all when it is full. */
export class Kept<K, V> {
	private all = new Map<K, V>();
	private most: number;

	constructor(most: number) {
		this.most = most;
	}

	get(k: K, make: (k: K) => V): V {
		let v = this.all.get(k);
		if (v === undefined) {
			v = make(k);
			if (this.all.size >= this.most) this.all.clear();
			this.all.set(k, v);
		}
		return v;
	}
}
