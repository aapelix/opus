/** Counts letters, words and sentences in the dictionary and in the examples. */

import { BOOK, LAW, PARLIAMENT, PROVERB, TATOEBA, WIKIPEDIA, kindOf, plain } from "./browse.ts";
import { each, spans, type Span } from "./each.ts";
import { isOld, syllables, type Index } from "./engine.ts";
import { Examples, type Ex, type Rows } from "./examples.ts";
import { digest } from "./files.ts";
import { add, bytes, first, group, lowerAll, norm, order, pieces, runes, sorted } from "./text.ts";

const ALPHABET = "abcdefghijklmnopqrstuvwxyzåäö";
const VOWELS = "aeiouyäöå";
const LETTERS = ALPHABET.length;
const TOP = 20;
const LONG_WORD = 20;
const LONG_LEMMA = 25;
const LONG_LINE = 40;

export type Counts = [string, number][];

export interface Source {
	sentences: number;
	words: number;
	chars: number;
}

export interface Record {
	name: string;
	unit: string;
	word: string;
	n: number;
}

/** Part is the counts of some of the examples. The last place of each list of lengths has the longer ones too. */
interface Part {
	/** pairs counts each two letters in a row. */
	pairs: number[];
	letters: number[];
	words: Map<string, number>;
	firsts: Map<string, number>;
	ends: Map<string, number>;
	wordLengths: number[];
	sentenceLengths: number[];
	sources: Source[];
}

/** Stats counts each example once and the words of today's Finnish. */
export interface Stats {
	all: Source;
	lemmas: number;
	lemmaChars: number;
	letter: Counts;
	double: Counts;
	pair: Counts;
	word: Counts;
	first: Counts;
	end: Counts;
	start: Counts;
	wordLengths: number[];
	lemmaLengths: number[];
	sentenceLengths: number[];
	/** harmony counts words with back, front, only neutral and both vowels. */
	harmony: number[];
	sources: [string, Source][];
	records: Record[];
}

const SOURCES: [string, number][] = [
	["Kirjat", BOOK],
	["Sananlaskut", PROVERB],
	["Eduskunta", PARLIAMENT],
	["Finlex", LAW],
	["Wikipedia", WIKIPEDIA],
	["Tatoeba", TATOEBA],
];

const zeros = (n: number): number[] => Array(n).fill(0);
const noSource = (): Source => ({ sentences: 0, words: 0, chars: 0 });

function bucket(lengths: number[], n: number): void {
	lengths[Math.min(n, lengths.length - 1)]++;
}

function ranked(m: Iterable<[string, number]>, n: number): Counts {
	return [...m].sort((a, b) => b[1] - a[1] || order(a[0], b[0])).slice(0, n);
}

export const isVowel = (c: string) => VOWELS.includes(c);

/** longest gives the length of the longest row of such letters. */
export function longest(w: string, letters: RegExp): number {
	return Math.max(0, ...(w.match(letters) ?? []).map((s) => s.length));
}

export const ROWS = [/[aeiouyäöå]+/g, /[b-df-hj-np-tv-xz]+/g];

export function isPalindrome(w: string): boolean {
	return w === Array.from(w).reverse().join("");
}

export function harmony(w: string): number {
	const [back, front] = [/[aou]/.test(w), /[äöy]/.test(w)];
	return back ? (front ? 3 : 0) : front ? 1 : 2;
}

const empty = (): Part => ({
	letters: zeros(LETTERS),
	pairs: zeros(LETTERS ** 2),
	words: new Map(),
	firsts: new Map(),
	ends: new Map(),
	wordLengths: zeros(LONG_WORD + 1),
	sentenceLengths: zeros(LONG_LINE + 1),
	sources: SOURCES.map(noSource),
});

function countSentence(p: Part, x: Ex): void {
	const words = pieces(lowerAll(plain(x.text)), /[^\p{Alphabetic}-]+/u);
	if (!words.length) return;
	add(p.firsts, words[0]);
	bucket(p.sentenceLengths, words.length);
	const kind = kindOf(x);
	const s = p.sources[SOURCES.findIndex((s) => s[1] === kind)];
	s.sentences++;
	s.words += words.length;
	for (const w of words) {
		const n = runes(w);
		s.chars += n;
		bucket(p.wordLengths, n);
		add(p.words, w);
		let last = -1;
		for (const c of w) {
			const at = ALPHABET.indexOf(c);
			if (at >= 0) p.letters[at]++;
			if (at >= 0 && last >= 0) p.pairs[last * LETTERS + at]++;
			last = at;
		}
	}
}

export function digests({ ex, parts }: { ex: Rows; parts: Span[] }) {
	const all = new Examples(ex);
	return (i: number) => Array.from(all.all(...parts[i]), (x) => digest(plain(x.text)));
}

export function count({ ex, fresh, parts }: { ex: Rows; fresh: Uint32Array; parts: Span[] }) {
	const all = new Examples(ex);
	return (i: number) => {
		const p = empty();
		for (const k of fresh.subarray(...parts[i])) countSentence(p, all.at(k));
		return p;
	};
}

function merge(sum: Part, p: Part): void {
	for (const key of ["letters", "pairs", "wordLengths", "sentenceLengths"] as const) p[key].forEach((n, i) => (sum[key][i] += n));
	for (const key of ["words", "firsts"] as const) for (const [w, n] of p[key]) add(sum[key], w, n);
	p.sources.forEach((s, i) => total(sum.sources[i], s));
}

function total(sum: Source, s: Source): void {
	sum.sentences += s.sentences;
	sum.words += s.words;
	sum.chars += s.chars;
}

async function countAll(ex: Examples): Promise<Part> {
	let parts = spans(ex.n);
	const seen = new Set<number>();
	const all = (await each(import.meta.url, digests, { ex: ex.bare, parts }, parts.length)).flat();
	const fresh = Uint32Array.from(all.flatMap((d, i) => (seen.size < seen.add(d).size ? [i] : [])));
	parts = spans(fresh.length);
	const sum = empty();
	for (const p of await each(import.meta.url, count, { ex: ex.bare, fresh, parts }, parts.length)) merge(sum, p);
	for (const [w, n] of sum.words) if (runes(w) >= 5) add(sum.ends, Array.from(w).slice(-3).join(""), n);
	return sum;
}

export async function stats(modern: Modern[], ex: Examples): Promise<Stats> {
	const p = await countAll(ex);
	const pairs = p.pairs.map((n, i): [string, number] => [ALPHABET[Math.floor(i / LETTERS)] + ALPHABET[i % LETTERS], n]).filter((x) => x[1]);
	const all = noSource();
	for (const s of p.sources) total(all, s);
	return {
		all,
		letter: ranked(
			p.letters.map((n, i) => [ALPHABET[i], n]),
			LETTERS,
		),
		double: ranked(
			pairs.filter(([s]) => s[0] === s[1]),
			TOP,
		),
		pair: ranked(
			pairs.filter(([s]) => s[0] !== s[1] && isVowel(s[0]) && isVowel(s[1])),
			TOP,
		),
		word: ranked(p.words, TOP),
		first: ranked(p.firsts, TOP),
		end: ranked(p.ends, TOP),
		wordLengths: p.wordLengths,
		sentenceLengths: p.sentenceLengths,
		sources: SOURCES.map(([name], i) => [name, p.sources[i]]),
		...ofLemmas(modern),
	};
}

function ofLemmas(modern: Modern[]) {
	const starts = new Map<string, number>();
	const lemmaLengths = zeros(LONG_LEMMA + 1);
	const harmonies = zeros(4);
	const record = (name: string, unit: string): Record => ({ name, unit, word: "", n: 0 });
	const records = [
		record("Pisin sana", "kirjainta"),
		record("Eniten tavuja", "tavua"),
		record("Pisin palindromi", "kirjainta"),
		record("Eniten vokaaleja peräkkäin", "vokaalia"),
		record("Eniten konsonantteja peräkkäin", "konsonanttia"),
	];
	let lemmaChars = 0;
	for (const { word, syllables } of modern) {
		const n = word.length;
		lemmaChars += n;
		bucket(lemmaLengths, n);
		add(starts, first(word));
		harmonies[harmony(word)]++;
		if (word.includes("-")) continue;
		const same = n > 4 && isPalindrome(word) ? n : 0;
		[n, syllables, same, ...ROWS.map((r) => longest(word, r))].forEach((n, i) => {
			const r = records[i];
			if (n > r.n || (n === r.n && bytes(word) < bytes(r.word))) [r.word, r.n] = [word, n];
		});
	}
	return { lemmas: modern.length, lemmaChars, lemmaLengths, harmony: harmonies, records, start: ranked(starts, LETTERS) };
}

/** Modern is a word of today's Finnish, with the classes of all its entries. */
export interface Modern {
	word: string;
	pos: number;
	syllables: number;
}

/** modern gives the words in alphabetical order, without those of other letters, phrases and suffixes. */
export function modern(ix: Index): Modern[] {
	const LAST: { [c: string]: string } = { "-": "", å: "{", ä: "|", ö: "}" };
	const all = new Map<string, number>();
	for (const [, r] of ix.all()) {
		const w = norm(r.lemma);
		if (isOld(r.source) || !/^[a-zåäö][a-zåäö-]*$/.test(w)) continue;
		// Words that differ only in hyphens go by those.
		const key = `${w.replace(/[-åäö]/g, (c) => LAST[c])}\0${w}`;
		all.set(key, (all.get(key) ?? 0) | r.pos);
	}
	return sorted(all).map(([key, pos]) => {
		const word = key.slice(key.indexOf("\0") + 1);
		return { word, pos, syllables: syllables(word).length };
	});
}

/** lists writes a line for each word, by its first letter: the word, its syllables and its classes as bits. */
export function lists(modern: Modern[]): [string, string][] {
	const by = new Map<string, string[]>();
	for (const m of modern) group(by, first(m.word), `${m.word}\t${m.syllables}\t${m.pos}\n`);
	return [...by].map(([c, v]) => [c, v.join("")]);
}
