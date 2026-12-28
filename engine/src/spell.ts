/** Finds misspelled words with the dictionary. */

import { unpacked } from "./data.ts";
import { Index, possessiveStems, splits } from "./dict.ts";
import { afterFirst, before, hasUpper, matchCase, norm, order, runes, startsUpper, strip, trim, upperFirst, words, type Span } from "./text.ts";
import { Words } from "./words.ts";

/** Issue is a part of a text that seems wrong. */
export interface Issue {
	start: number;
	end: number;
	kind: "repeat" | "case" | "typo";
	fixes: string[];
}

const MOST_FIXES = 5;
/** MOST_FIXED is how many different unknown words of a text get fixes. */
const MOST_FIXED = 40;
/** SURE is the most a fix of a capitalised word may cost for it to count as a typo and not a name. */
const SURE = 2;

const CLITICS = ["kin", "kaan", "kään", "ko", "kö", "han", "hän", "pa", "pä"];
/** COMMON are words the dictionary lacks. */
const COMMON = new Set(
	(
		"esim jne mm ym yms ks kts ns nk vrt ts tms jms em ao ko huom vs klo puh os ry oy oyj tri prof dos eaa jaa ekr jkr kpl krs " +
		"alk lk vt ma ti ke to pe la su jäl km kg mg cm mm dl ml cl kwh kw min snt so nyk"
	).split(" "),
);
const NO = /^(en|et|ei|emme|ette|eivät|älä|älköön|älkäämme|älkää|älkööt)(kä|kö|hän|pä|köhän|kään)?$/;

export interface Fix {
	cost: number;
	word: string;
}

/** Speller checks spelling on its own, in a browser. */
export class Speller {
	private ix: Index;
	private words: Words;

	/** b is spell.bin. */
	constructor(b: Uint8Array) {
		const [entries, postings, forms, weights] = unpacked(b, 4);
		this.ix = new Index([entries, postings, forms, new Uint8Array()]);
		this.words = new Words(weights, this.ix.n);
	}

	check(text: string): Issue[] {
		return check(this.ix, this.words, text);
	}
}

export function check(ix: Index, dictionary: Words, text: string): Issue[] {
	const c = new Checker(ix, dictionary);
	const out: Issue[] = [];
	let [last, end] = ["", 0];
	for (const [from, to] of words(text)) {
		const word = text.slice(from, to);
		const key = norm(word);
		const gap = text.slice(end, from);
		if (key === last && !trim(gap) && !gap.includes("\n") && c.isKnown(key)) {
			out.push({ start: end, end: to, kind: "repeat", fixes: [""] });
			end = to;
			continue;
		}
		[last, end] = [key, to];
		if (isGlued(text, from, to)) continue;
		for (const [a, b] of c.parts(word, key)) {
			const issue = c.check(text, from + a, from + b);
			if (issue) out.push(issue);
		}
	}
	return out;
}

/** meant gives the words a query may have been meant as, best first. */
export function meant(ix: Index, dictionary: Words, q: string, most: number): Fix[] {
	return new Checker(ix, dictionary).find(norm(q), most);
}

class Checker {
	private ix: Index;
	private words: Words;
	private known = new Map<string, boolean>();
	private fixes = new Map<string, Fix[]>();

	constructor(ix: Index, words: Words) {
		this.ix = ix;
		this.words = words;
	}

	/** parts splits a hyphenated word not in the dictionary, so that each part is checked on its own. */
	parts(word: string, key: string): Span[] {
		if (!word.includes("-") || this.isName(key) || this.isKnown(key)) return [[0, word.length]];
		return Array.from(word.matchAll(/[^-]+/g), (m) => [m.index, m.index + m[0].length]);
	}

	check(text: string, start: number, end: number): Issue | undefined {
		const word = text.slice(start, end);
		const rest = afterFirst(word);
		if (!rest || hasUpper(rest) || isForeign(word)) return;
		const key = norm(word);
		const isCapital = startsUpper(word);
		if (this.isName(key)) return isCapital ? undefined : { start, end, kind: "case", fixes: [word.split("-").map(upperFirst).join("-")] };
		if (this.isKnown(key)) {
			const name = isCapital ? undefined : this.ix.name(key);
			return name === undefined ? undefined : { start, end, kind: "case", fixes: [name] };
		}
		if (isCapital && !isSentenceStart(text.slice(0, start))) return;
		const fixes = this.fixesOf(key);
		if (fixes.some((f) => f.word.replaceAll("-", "") === key) || (isCapital && !(fixes[0]?.cost <= SURE))) return;
		return { start, end, kind: "typo", fixes: fixes.map((f) => matchCase(word, f.word)) };
	}

	/** isName is true of a name, also with a clitic. */
	private isName(w: string): boolean {
		if (this.words.isName(w)) return true;
		return !this.ix.isListed(w) && CLITICS.some((c) => w.endsWith(c) && this.words.isName(w.slice(0, -c.length)));
	}

	/**
	 * isKnown is true of a word: a form in the dictionary, one with a possessive
	 * suffix or clitic, a compound of these, or a regular variant of one.
	 */
	isKnown(w: string): boolean {
		let yes = this.known.get(w);
		if (yes === undefined) this.known.set(w, (yes = this.isListed(w) || variants(w).some((v) => this.isListed(v))));
		return yes;
	}

	private isListed(w: string): boolean {
		const { ix } = this;
		return COMMON.has(w) || NO.test(w) || ix.isListed(w) || ix.analyse(w).length > 0 || ix.isCompound(w) || ix.known(w).length > 0;
	}

	/** weight says how common w is: of a compound, how common its last part is. */
	private weight(w: string): number {
		for (const end of [w, ...splits(w).map((s) => s[1])]) {
			const ids = this.ix.lookupAll(end);
			if (ids.length || runes(end) <= 4) return Math.max(0, ...ids.map((id) => this.words.weight(id)));
		}
		return 0;
	}

	/** fixesOf gives the words w may have been meant as, best first. */
	private fixesOf(w: string): Fix[] {
		let fixes = this.fixes.get(w);
		if (!fixes) {
			if (this.fixes.size >= MOST_FIXED) return [];
			this.fixes.set(w, (fixes = this.find(w, MOST_FIXES)));
		}
		return fixes;
	}

	find(w: string, count: number): Fix[] {
		const { ix } = this;
		const n = runes(w);
		const most = n <= 3 ? 2 : n <= 6 ? 3 : 4;
		const found = new Map<string, Fix & { weight: number }>();
		const add = (word: string, limit: number) => {
			if (word === w || found.has(word)) return;
			const isShort = word === `${w}t` && /[uy]$/.test(w);
			const cost = isShort ? 1 : costOf(w, word);
			if (cost <= limit) found.set(word, { cost, word, weight: this.weight(word) });
		};
		for (const s of ix.near(w, n >= 4 ? 2 : 1)) add(s, most);
		for (const s of accents(w)) if (ix.isListed(s)) add(s, 2 * n);
		if (n >= 8 && ![...found.values()].some((f) => f.cost <= SURE)) for (const s of this.compounds(w)) add(s, most);
		return [...found.values()]
			.sort((a, b) => a.cost - b.cost || b.weight - a.weight || order(a.word, b.word))
			.slice(0, count)
			.map(({ cost, word }) => ({ cost, word: ix.name(word) ?? word }));
	}

	/** compounds gives compounds one edit from w, made by fixing one end of it where the other is right. */
	private compounds(w: string): string[] {
		const { ix } = this;
		const out: string[] = [];
		for (const [front, head] of splits(w)) {
			if (runes(front) < 3 || runes(head) < 4) continue;
			if (ix.isListed(front)) out.push(...ix.near(head, 1).map((s) => front + s));
			if (ix.isListed(head)) out.push(...ix.near(front, 1).map((s) => s + head));
		}
		return out.filter((s) => ix.isCompound(s));
	}
}

const SWAPS = [
	["ten", "ien"], ["itten", "iden"], ["eja", "eita"], ["ejä", "eitä"], ["ain", "akin"], ["äin", "äkin"], ["ine", "issa"], ["ine", "issä"],
	["ta", "taan"], ["tä", "tään"], ["kse", ""], ["sti", "n"],
];

/**
 * variants gives the forms w may be a variant of, or have an ending the
 * dictionary does not analyse on: "kielten" gives "kielien", "ollessaan"
 * gives "ollessa" and "ei käytetä" gives "käytetään".
 */
export function variants(w: string): string[] {
	const isLong = (s: string | undefined) => s !== undefined && runes(s) > 2;
	const without = (s: string, end: string) => {
		const stem = before(s, end);
		return isLong(stem) ? stem : undefined;
	};
	const starts = [w, ...CLITICS.map((c) => without(w, c)).filter((s) => s !== undefined)];
	const bases = starts.flatMap((b) => {
		const out = possessiveStems(b).filter(isLong);
		if (runes(b) > 4 && /([aeiouyäö])\1n$/.test(b)) out.push(strip(b, 2));
		return out;
	});
	const all = [...starts, ...bases];
	const swapped = all.flatMap((b) => SWAPS.flatMap(([from, to]) => without(b, from)?.concat(to) ?? []));
	return [...all.slice(1), ...swapped];
}

const PAIRS: Record<string, string> = { a: "ä", ä: "a", o: "ö", ö: "o" };

/**
 * accents swaps each a, o, ä and ö of w in turn for its pair, as when typed on
 * a keyboard without ä and ö.
 */
export function accents(w: string): string[] {
	const n = w.match(/[aoäö]/g)?.length ?? 0;
	if (n > 8) return [];
	return Array.from({ length: (1 << n) - 1 }, (_, i) => {
		let mask = i + 1;
		return w.replace(/[aoäö]/g, (c) => {
			const isSwapped = mask & 1;
			mask >>= 1;
			return isSwapped ? PAIRS[c] : c;
		});
	});
}

/**
 * costOf is how far apart a and b are, in half edits. Doubling or undoubling a
 * letter, or mixing up a and ä or o and ö, costs one; adding, dropping,
 * changing or swapping a letter costs two.
 */
export function costOf(a: string, b: string): number {
	const [x, y] = [Array.from(a), Array.from(b)];
	const gap = (s: string[], i: number) => (s[i - 1] === s[i] || s[i + 1] === s[i] ? 1 : 2);
	const ys = y.map((_, j) => gap(y, j));
	let old: number[] = [];
	let row = [0];
	ys.forEach((g, j) => row.push(row[j] + g));
	for (let i = 1; i <= x.length; i++) {
		const p = x[i - 1];
		const drop = gap(x, i - 1);
		const now = [row[0] + drop];
		for (let j = 1; j <= y.length; j++) {
			const q = y[j - 1];
			const change = p === q ? 0 : PAIRS[p] === q ? 1 : 2;
			let d = Math.min(row[j - 1] + change, row[j] + drop, now[j - 1] + ys[j - 1]);
			if (i > 1 && j > 1 && p === y[j - 2] && x[i - 2] === q) d = Math.min(d, old[j - 2] + 2);
			now.push(d);
		}
		[old, row] = [row, now];
	}
	return row[y.length];
}

/** isForeign is true of a word with a letter Finnish is not written with. */
function isForeign(word: string): boolean {
	return /[^\P{Alphabetic}a-zåäöšž]/u.test(norm(word));
}

/**
 * isSentenceStart is true if a sentence or line starts after a text, so that a
 * capital tells nothing of a word being a name.
 */
export function isSentenceStart(text: string): boolean {
	let i = text.length - 1;
	while (i >= 0 && text[i] !== "\n" && /[\p{White_Space}"'«»“”„‘’()[\]–—\-*•]/u.test(text[i])) i--;
	return i < 0 || "\n.!?…:".includes(text[i]);
}

const isSpace = (c: string) => /\p{White_Space}/u.test(c);

/**
 * isGlued is true if a word is part of something else, such as a link, an email
 * address, a number or a word with a foreign ending like "show'n".
 */
export function isGlued(text: string, from: number, to: number): boolean {
	let [start, end] = [from, to];
	while (start > 0 && !isSpace(text[start - 1])) start--;
	while (end < text.length && !isSpace(text[end])) end++;
	if (/:\/\/|@|www\./i.test(text.slice(start, end))) return true;
	const [before, wayBefore] = Array.from(text.slice(Math.max(0, from - 4), from)).reverse();
	const [after, wayAfter] = text.slice(to, to + 4);
	return isTouching(before, wayBefore) || isTouching(after, wayAfter);
}

/**
 * isTouching is true if c, next to a word, joins it to more text, as a digit
 * does, or a full stop or colon with a letter or digit beyond it.
 */
function isTouching(c = "", beyond = ""): boolean {
	if (/^[\p{N}/\\_#&=+%$€]/u.test(c)) return true;
	if (c === "-") return /^[\p{White_Space},]/u.test(beyond);
	return /^[.:'’]$/.test(c) && /^[\p{Alphabetic}\p{N}]/u.test(beyond);
}
