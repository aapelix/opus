/** Finds the idioms and slang of a text in the dictionaries, to help a translator with what they mean. */

import type { Index } from "./dict.ts";
import { caseOf, F, formOf } from "./morph.ts";
import { sentences, tokens, unique } from "./text.ts";

export interface Hint {
	phrase: string;
	meaning: string;
}

/** Phrases are in hints.json by the lemma of their longest word. sana/src/hints.ts writes it. */
export type Phrases = Record<string, [phrase: string, meaning: string][]>;

/** Word is a word of a text or phrase: what it may be a form of, and in which forms. */
interface Word {
	text: string;
	lemmas: string[];
	forms: Set<number>;
}

const MOST = 30;
/** BE are the spoken forms of "olla" that are not in the dictionary. */
const BE = /^(oo[nto]?|ooks|oot(ko|ks)|on(ks|kse)|ois(in|it|ko|ks)?|ollu)$/;
/** OBJECT are the cases that an object changes between. */
const OBJECT = [F.NOM_SG, F.GEN_SG, F.PAR_SG, F.NOM_PL, F.PAR_PL];

/** wordOf reads a word. As the first of a phrase, one that may be an infinitive is only that. */
function wordOf(ix: Index, text: string, isFirst = false): Word {
	if (BE.test(text)) return { text, lemmas: ["olla"], forms: new Set() };
	const every = ix.analyse(text);
	const infinitives = every.filter((a) => a.tags.some((t) => formOf(t) === F.INF1));
	const all = isFirst && infinitives.length ? infinitives : every;
	return { text, lemmas: unique(all.map((a) => ix.rec(a.id).lemma)), forms: new Set(all.flatMap((a) => a.tags.map((t) => caseOf(t) || formOf(t)))) };
}

/** isSame is true if a word can be that of a phrase. A verb, a lone word and the words of a long phrase may be in any form. */
function isSame(p: Word, w: Word, isFree: boolean): boolean {
	if (p.text === w.text) return true;
	if (!p.lemmas.some((l) => w.lemmas.includes(l))) return false;
	const inObject = (x: Word) => OBJECT.some((f) => x.forms.has(f));
	return isFree || [...p.forms].some((f) => w.forms.has(f)) || (inObject(p) && inObject(w));
}

/** placeOf finds the words of a phrase near each other in a sentence. Its verb may be before or after the rest. */
function placeOf(phrase: Word[], sentence: Word[]): number[] | undefined {
	const [verb, rest] = phrase[0].forms.has(F.INF1) ? [phrase[0], phrase.slice(1)] : [undefined, phrase];
	const find = (p: Word, places: number[], isFree: boolean) => places.find((i) => sentence[i] && isSame(p, sentence[i], isFree));
	const isFree = phrase.length === 1 || rest.length > 2;
	for (const from of sentence.keys()) {
		const at: number[] = [];
		for (const p of rest) {
			const last = at.at(-1);
			const next = find(p, last === undefined ? [from] : [last + 1, last + 2], isFree);
			if (next === undefined) break;
			at.push(next);
		}
		if (at.length < rest.length) continue;
		if (!verb) return at;
		const to = at[at.length - 1];
		const head = find(verb, [from - 1, from - 2, from - 3, from - 4, to + 1, to + 2], true);
		if (head !== undefined) return [head, ...at];
	}
}

export class Hints {
	private ix: Index;
	private phrases: Phrases;

	constructor(b: Uint8Array, ix: Index) {
		this.ix = ix;
		this.phrases = JSON.parse(new TextDecoder().decode(b));
	}

	/** of gives the phrases in a text. */
	of(text: string): Hint[] {
		const out = new Map<string, Hint>();
		for (const s of sentences(text)) for (const h of this.inSentence(tokens(s).map((t) => wordOf(this.ix, t)))) out.set(h.phrase, h);
		return [...out.values()].slice(0, MOST);
	}

	/** inSentence leaves out the phrases whose words are all in a longer one. */
	private inSentence(sentence: Word[]): Hint[] {
		const lemmas = unique(sentence.flatMap((w) => [w.text, ...w.lemmas])).filter((l) => Object.hasOwn(this.phrases, l));
		const found = lemmas.flatMap((l) => this.phrases[l]).flatMap(([phrase, meaning]) => {
			const at = placeOf(phrase.split(" ").map((t, i) => wordOf(this.ix, t, i === 0)), sentence);
			return at ? [{ phrase, meaning, at }] : [];
		});
		const isWithin = (a: number[], b: number[]) => a.length < b.length && a.every((i) => b.includes(i));
		return found.filter((h) => !found.some((o) => isWithin(h.at, o.at))).map(({ phrase, meaning }) => ({ phrase, meaning }));
	}
}
