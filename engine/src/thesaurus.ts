/** Finds what could stand for a word. */

import type { App } from "./app.ts";
import type { Ex } from "./corpus.ts";
import type { Analysis } from "./dict.ts";
import { spell } from "./morph.ts";
import { matchCase, norm, tokens, unique, words } from "./text.ts";
import type { Saying } from "./words.ts";

const MOST_SYNONYMS = 12;
const MOST_SAYINGS = 5;
const MOST_EXAMPLES = 3;
const MOST_WAYS = 3;

export interface Synonym {
	lemma: string;
	forms: string[];
	register: string[];
}

export interface Reading {
	lemma: string;
	def: string;
	synonyms: Synonym[];
}

export interface Mark {
	start: number;
	end: number;
	synonyms: boolean;
	idioms: boolean;
}

export interface Suggestions {
	readings: Reading[];
	meant: Saying[];
	sayings: Saying[];
	examples: Ex[];
}

/** meanings gives the lemmas of a word that the meanings of sayings have. */
function meanings({ words }: App, lemmas: string[]): number[] {
	return lemmas.map((l) => words.meaning(l)).filter((m) => m !== undefined);
}

/** inflect puts another word in the form that a is in, in up to three ways. */
export function inflect({ ix }: App, other: string, pos: number, a: Analysis): string[] {
	let pre = "";
	let ids = ix.byLemma(other);
	if (!ids.length) {
		const lemma = ix.partsOfUnknown(other).at(-1)?.lemma;
		if (lemma === undefined || !other.endsWith(lemma)) return [];
		[pre, ids] = [other.slice(0, other.length - lemma.length), ix.byLemma(lemma)];
	}
	const out = new Set<string>();
	for (const id of ids) {
		const r = ix.rec(id);
		if (r.pos && pos && !(r.pos & pos)) continue;
		const all = ix.allForms(id);
		for (const tag of a.tags) {
			const form = all.first(tag);
			const s = form === undefined ? undefined : spell(all, tag, form, a);
			if (s !== undefined && out.size < MOST_WAYS) out.add(pre + s);
		}
	}
	return [...out];
}

/** telling gives the readings of a word that say something. */
const telling = ({ ix }: App, word: string) => ix.analyse(word).filter((a) => !ix.isEmpty(a.id));

function hasSynonyms(app: App, word: string): boolean {
	const key = norm(word);
	return telling(app, word).some((a) => {
		const { lemma, pos } = app.ix.rec(a.id);
		const own = norm(lemma);
		return app.words.synonyms(a.id).some((s) => norm(s) !== own && inflect(app, s, pos, a).some((f) => norm(f) !== key));
	});
}

function readings(app: App, word: string): Reading[] {
	const { ix, defs } = app;
	const key = norm(word);
	const out = new Map<string, Reading>();
	for (const a of telling(app, word)) {
		const { lemma, pos } = ix.rec(a.id);
		const own = norm(lemma);
		const synonyms: Synonym[] = [];
		for (const other of unique(app.words.synonyms(a.id))) {
			if (norm(other) === own) continue;
			const forms = inflect(app, other, pos, a).filter((f) => norm(f) !== key);
			if (forms.length) synonyms.push({ lemma: other, forms: forms.map((f) => matchCase(word, f)), register: defs.of(ix, other)?.register ?? [] });
		}
		// Those without a register come first.
		synonyms.sort((a, b) => Number(a.register.length > 0) - Number(b.register.length > 0)).splice(MOST_SYNONYMS);
		const reading = { lemma, def: defs.get(a.id)?.text ?? "", synonyms };
		const same = JSON.stringify(reading);
		if (!out.has(same)) out.set(same, reading);
	}
	return [...out.values()].sort((a, b) => Number(!a.synonyms.length) - Number(!b.synonyms.length));
}

/** meaningOf finds sayings that mean what word does in a sentence. Both are given as meanings. */
function meaningOf({ words }: App, word: number[], sentence: Set<number>): number[] {
	const found: { missing: number; length: number; saying: number }[] = [];
	for (const l of word) {
		for (const [saying, k] of words.meantBy(l)) {
			const c = words.saying(saying).clause(k);
			const { length } = c.words;
			const missing = c.words.filter((w) => !w.some((l) => sentence.has(l))).length;
			const isClose = missing === 1 && length === 2 && c.isHeaded && c.words[0].some((l) => word.includes(l));
			if (!missing || isClose) found.push({ missing, length, saying });
		}
	}
	found.sort((a, b) => a.missing - b.missing || b.length - a.length || a.saying - b.saying);
	return unique(found.map((f) => f.saying)).slice(0, MOST_SAYINGS);
}

/** marks finds the words of a text that something could stand for. */
export function marks(app: App, text: string): Mark[] {
	const known = new Map<string, { synonyms: boolean; own: number[] }>();
	const out: Mark[] = [];
	let at = 0;
	for (const sentence of text.split(/(?<=[.!?\n])/)) {
		const found = words(sentence).map(([from, to]) => {
			const w = sentence.slice(from, to);
			let k = known.get(w);
			if (!k) known.set(w, (k = { synonyms: hasSynonyms(app, w), own: meanings(app, app.ix.lemmas(w)) }));
			return { ...k, start: at + from, end: at + to };
		});
		const all = new Set(found.flatMap((f) => f.own));
		for (const { start, end, synonyms, own } of found) {
			const idioms = meaningOf(app, own, all).length > 0;
			if (synonyms || idioms) out.push({ start, end, synonyms, idioms });
		}
		at += sentence.length;
	}
	return out;
}

/** suggest gives what could stand for a word of a sentence. */
export async function suggest(app: App, sentence: string, word: string): Promise<Suggestions> {
	const { ix } = app;
	const own = ix.lemmas(word);
	const near = words(sentence).flatMap(([from, to]) => ix.lemmas(sentence.slice(from, to)));
	const found = readings(app, word);
	const meant = meaningOf(app, meanings(app, own), new Set(meanings(app, near)));
	const names = unique(found.map((r) => norm(r.lemma)));
	const sayings = unique(names.flatMap((n) => app.words.sayingsOf(n))).filter((i) => !meant.includes(i));

	const around = new Set(near.filter((l) => !own.includes(l)));
	const known = new Map<string, boolean>();
	const isNear = (w: string) => {
		let yes = known.get(w);
		if (yes === undefined) known.set(w, (yes = ix.lemmas(w).some((l) => around.has(l))));
		return yes;
	};
	const examples = (await Promise.all(names.map((n) => app.ex.of(n)))).flat().map((x) => ({ x, common: tokens(x.text).filter(isNear).length }));
	const saying = (i: number) => app.words.saying(i);
	return {
		readings: found,
		meant: meant.map(saying),
		sayings: sayings.slice(0, MOST_SAYINGS).map(saying),
		examples: examples
			.sort((a, b) => b.common - a.common)
			.slice(0, MOST_EXAMPLES)
			.map((e) => e.x),
	};
}
