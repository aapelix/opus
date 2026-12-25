/** Finds the words that rhyme. */

import { each, spans, type Span } from "./each.ts";
import { indexOf, type Dict } from "./engine.ts";
import type { Examples } from "./examples.ts";
import { share } from "./files.ts";
import { of, type Syllables } from "./syllables.ts";
import { group, norm } from "./text.ts";

const COMMON = 3;
const MOST = 100;
const NONE = -1;
/** SYLLABLES is more than there are syllables. */
const SYLLABLES = 2 ** 17;
const VOWEL = /[aeiouyäöåéèêüõàáô]/;

/** Syllable is the numbers of a syllable and of its rime, which starts with its first vowel. */
type Syllable = [number, number];

export interface Group {
	syllables: number;
	words: string[];
}

/** keyOf is the rime of the syllable n from the end, and those after it. */
function keyOf(syl: Syllable[], n: number): number | undefined {
	const rime = syl[n - 1]?.[1] ?? NONE;
	const rest = n === 1 ? [NONE] : syl.slice(0, n - 1).map((s) => s[0]);
	if (rime !== NONE) return rest.reduce((key, s) => key * SYLLABLES + s + 1, rime);
}

/** merged joins two lists of numbers in order. */
function merged(a: number[] = [], b: number[] = []): number[] {
	return a.length && b.length ? [...a, ...b].sort((x, y) => x - y) : a.length ? a : b;
}

/** shared puts numbers where every thread can read them. */
const shared = (v: number[]) => new Int32Array(share(new Uint8Array(Int32Array.from(v).buffer)));

const clean = (s: string) => norm(s).replace(/[-'’ ]/g, "");

export class Rhymes {
	/** The words are numbered. syl has the syllables of each in turn, the last one first, and starts tells where they start. */
	private lemmas: string[] = [];
	private syl: number[] = [];
	private starts = [0];
	private heads: number[] = [];
	private rare: number[] = [];
	/** tails are the words that each is a compound of, if it ends in them. */
	private tails: number[][] = [];
	private number = new Map<string, number>();
	private rimes: number[] = [];
	/** by has the words by their last syllables that rhyme: two, or the only one. Each has a list for each length, those of rare words last. */
	private by = new Map<number, number[][]>();
	/** close has those whose last three rhyme. */
	private close = new Map<number, number[]>();
	/** longest is how many syllables a word has at most. */
	private longest = 0;

	/** from is the rhymes that another thread sent. */
	static from(all: Rhymes): Rhymes {
		return Object.assign(new Rhymes(), all);
	}

	static async build(dict: Dict, ex: Examples): Promise<Rhymes> {
		const seen = new Set<string>();
		const ids: number[] = [];
		const ix = indexOf(dict);
		for (const [id, { lemma }] of ix.all()) {
			if (/[-\u2010\u2011]$/.test(lemma) || lemma.includes(" ") || seen.has(norm(lemma))) continue;
			seen.add(norm(lemma));
			ids.push(id);
		}
		const out = new Rhymes();
		const some = spans(ids.length).map(([from, to]) => ids.slice(from, to));
		for (const [id, syllables] of (await each(import.meta.url, cut, { dict, some }, some.length)).flat()) {
			const { lemma } = ix.rec(id);
			out.add(lemma, syllables, ex.count(lemma) < COMMON);
		}
		const lemmas = out.lemmas.map(norm);
		const parts = spans(lemmas.length);
		out.tails = (await each(import.meta.url, tails, { dict, lemmas, parts }, parts.length)).flat();
		const { syl, starts, heads, rare, rimes } = out;
		return Object.assign(out, { syl: shared(syl), starts: shared(starts), heads: shared(heads), rare: shared(rare), rimes: shared(rimes) });
	}

	add(lemma: string, { parts, head }: Syllables, isRare: boolean): void {
		const syl = parts.toReversed().map((x) => this.syllable(clean(x)));
		const key = keyOf(syl, Math.min(2, syl.length));
		if (key === undefined) return;
		const word = this.lemmas.push(lemma) - 1;
		const lists = this.by.get(key) ?? [];
		(lists[2 * syl.length + Number(isRare)] ??= []).push(word);
		this.by.set(key, lists);
		const three = keyOf(syl, 3);
		if (three !== undefined) group(this.close, three, word);
		this.longest = Math.max(this.longest, syl.length);
		for (const s of syl) this.syl.push(s[0]);
		this.starts.push(this.syl.length);
		this.heads.push(head);
		this.rare.push(Number(isRare));
		this.tails.push([]);
	}

	private syllable(s: string): Syllable {
		let n = this.number.get(s);
		if (n === undefined) {
			n = this.rimes.push(NONE) - 1;
			this.number.set(s, n);
			// A rime is a syllable too, and its own rime.
			const i = s.search(VOWEL);
			if (i >= 0) this.rimes[n] = this.syllable(s.slice(i))[0];
		}
		return [n, this.rimes[n]];
	}

	private get(s: string): Syllable {
		const of = (s: string) => this.number.get(s) ?? NONE;
		const i = s.search(VOWEL);
		return [of(s), i < 0 ? NONE : of(s.slice(i))];
	}

	/** rhyming counts the syllables of a word that rhyme, from the first sound of the last one that differs. */
	private rhyming(a: Syllable[], word: number): number {
		const from = this.starts[word];
		const most = Math.min(a.length, this.starts[word + 1] - from);
		let same = 0;
		while (same < most && a[same][0] !== NONE && a[same][0] === this.syl[from + same]) same++;
		if (same === most) return 0;
		const rime = a[same][1];
		return rime !== NONE && rime === this.rimes[this.syl[from + same]] ? same + 1 : 0;
	}

	/** near gives the words of a key in lists, first those that have about so many syllables. */
	private *near(key: number | undefined, length: number): Generator<number[]> {
		const lists = (key !== undefined && this.by.get(key)) || [];
		for (const rare of [0, 1]) {
			yield lists[2 * length + rare] ?? [];
			for (let d = 1; d <= this.longest; d++) yield merged(lists[2 * (length - d) + rare], lists[2 * (length + d) + rare]);
		}
	}

	/** of finds the rhymes of a word with these syllables, the longest first. */
	of({ parts, head }: Syllables): Group[] {
		const syl = parts.toReversed().map((x) => this.get(clean(x)));
		const length = (i: number) => this.starts[i + 1] - this.starts[i];
		const rhyme = (i: number) => {
			const n = this.rhyming(syl, i);
			const own = this.heads[i];
			return n && ((n > own && own !== head) || own === length(i)) ? n : 0;
		};
		const found = new Map<number, string[]>();
		/** take adds the words that rhyme with a fitting number of syllables. */
		const take = (words: number[], fits: (n: number) => boolean) => {
			for (const i of words) {
				const n = rhyme(i);
				if (!n || !fits(n)) continue;
				const same = found.get(n) ?? [];
				// A compound of another rhyme adds nothing.
				if (same.length === MOST || this.tails[i].some((t) => rhyme(t) === n)) continue;
				found.set(n, same);
				same.push(this.lemmas[i]);
			}
		};
		const isFull = (n: number) => found.get(n)?.length === MOST;
		for (const words of head === 1 ? this.near(keyOf(syl, 1), syl.length) : []) take(words, () => true);
		const three = keyOf(syl, 3);
		const far = (i: number) => this.rare[i] * 1000 + Math.abs(length(i) - syl.length);
		const close = (three !== undefined && this.close.get(three)) || [];
		take(
			close.toSorted((a, b) => far(a) - far(b)),
			() => true,
		);
		// The third syllable may have no vowel, and so no key.
		const isOdd = syl.length > 2 && three === undefined;
		for (const words of this.near(keyOf(syl, 2), syl.length)) {
			if (isFull(2) && !isOdd) break;
			take(words, (n) => n === 2 || isOdd);
		}
		return [...found].sort((a, b) => b[0] - a[0]).map(([syllables, words]) => ({ syllables, words }));
	}
}

export function cut({ dict, some }: { dict: Dict; some: number[][] }) {
	const ix = indexOf(dict);
	return (i: number) =>
		some[i].flatMap((id): [number, Syllables][] => {
			const s = of(ix, id);
			return s ? [[id, s]] : [];
		});
}

export function tails({ dict, lemmas, parts }: { dict: Dict; lemmas: string[]; parts: Span[] }) {
	const ix = indexOf(dict);
	const at = new Map(lemmas.map((l, i) => [l, i]));
	return (i: number) =>
		lemmas.slice(...parts[i]).map((l) => {
			const out: number[] = [];
			for (let k = 3; k < l.length; k++) {
				const tail = at.get(l.slice(k));
				if (tail !== undefined && ix.lookup(l.slice(0, k)).length) out.push(tail);
			}
			return out;
		});
}
