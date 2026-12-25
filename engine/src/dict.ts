/** The word index: what a word is a form of, and what it is made of. */

import { Data, utf8 } from "./data.ts";
import { entriesOf } from "./explain.ts";
import { Fst } from "./fst.ts";
import {
	ABBR, ADJ, CONJ, F, NEG, NUM, POSTP, PREP, PRON, SUBST, VERB, formOf, fullForms, isParticiple, isVowel, spell,
	type Endings, type Entry, type Forms, type Spec,
} from "./morph.ts";
import { Kept, afterFirst, before, bytes, first, hasSpace, hasUpper, last, norm, order, runes, startsUpper, strip, trimEnd, unique, upperAll, upperFirst } from "./text.ts";

/** The sources of entries, the best first. */
export const KOTUS = 0;
export const WIKT = 1;

/** Rec is an entry of the dictionary. */
export interface Rec extends Entry {
	pos: number;
	homonym: number;
	labels: number;
	source: number;
}

/** Hit is an entry found, and the form it was found by. */
export interface Hit {
	id: number;
	lemma: string;
	form: string;
}

/** Analysis is an entry a word is a form of, and which forms. */
export interface Analysis extends Endings {
	id: number;
	tags: number[];
}

/** Part is a word that a compound is made of, as it is in the compound and as it is alone. */
export interface Part {
	surface: string;
	lemma: string;
}

/** Files are the files of the index: entries.bin, postings.bin, forms.fst and lemmas.fst. */
export type Files = Uint8Array[];

const MOST_HITS = 20;
/** LONGEST_END is the most letters a form may have after what it shares with a listed one. */
const LONGEST_END = 10;
/** STEM_ENDS are what may be in place of those letters. */
const STEM_ENDS = ["", "a", "ä", "e", "i", "n", "s", "t", "u", "y", "ut", "yt", "nen", "en", "jen", "na", "nä"];
const GUESS_MIN = 4;
const MAX_PARTS = 4;
const CLITICS = [["kin", "kin"], ["kaan", "kään"], ["ko", "kö"], ["han", "hän"], ["pa", "pä"]];
const NO_HEADS = new Set(["ismi", "isti", "nisti", "otus", "into"]);
const EMPTY = new Set(["olla", "jokin", "joku"]);

export class Index {
	readonly n: number;
	private entries: Data;
	private postings: Data;
	private forms: Fst;
	private lemmaKeys: Fst;
	private recs: Kept<number, Rec>;
	private inflected: Kept<number, Forms>;
	private analysed: Kept<string, Analysis[]>;
	private looked: Kept<string, number[]>;
	private made: Kept<string, number[]>;

	/** It remembers about so many answers of each kind. */
	constructor([entries, postings, forms, lemmas]: Files, most = 1 << 10) {
		this.entries = new Data(entries);
		this.postings = new Data(postings);
		this.forms = new Fst(forms);
		this.lemmaKeys = new Fst(lemmas);
		this.n = this.entries.u32(0);
		this.recs = new Kept(4 * most);
		this.inflected = new Kept(most);
		this.analysed = new Kept(2 * most);
		this.looked = new Kept(4 * most);
		this.made = new Kept(most);
	}

	rec(id: number): Rec {
		return this.recs.get(id, () => this.read(id));
	}

	private read(id: number): Rec {
		const { b } = this.entries;
		const from = 6 + 4 * this.n + this.entries.u32(4 + 4 * id);
		const at = from + this.entries.u16(from - 2);
		const spec = (i: number): Spec => ({ tn: b[i], av: b[i + 1] ? String.fromCharCode(b[i + 1]) : "", flags: b[i + 2] });
		return {
			lemma: utf8(b, from, at),
			pos: this.entries.u16(at),
			homonym: b[at + 2],
			cut: b[at + 3] && utf8(b, from, from + b[at + 3]).length,
			specs: [spec(at + 4), spec(at + 7), spec(at + 10)],
			front: spec(at + 13),
			labels: b[at + 16],
			source: b[at + 17],
		};
	}

	*all(): Generator<[number, Rec]> {
		for (let id = 0; id < this.n; id++) yield [id, this.rec(id)];
	}

	/** ids reads the entries of a value in the forms: one, or a place in the postings. */
	private ids(v: number): number[] {
		const p = Math.floor(v / 2);
		if (v % 2) return [p];
		return Array.from({ length: this.postings.b[p] }, (_, i) => this.postings.u32(p + 1 + 4 * i));
	}

	private pushHits(form: string, v: number, out: Hit[]): void {
		for (const id of this.ids(v)) {
			const { lemma } = this.rec(id);
			if (!out.some((h) => h.id === id || h.lemma === lemma)) out.push({ id, lemma, form: norm(lemma) === form ? lemma : form });
		}
	}

	private pushKnown(form: string, out: Hit[]): void {
		for (const id of this.known(form)) {
			const { lemma } = this.rec(id);
			if (!out.some((h) => h.lemma === lemma)) out.push({ id, lemma, form });
		}
	}

	exact(q: string): Hit[] {
		const key = norm(q);
		const hits: Hit[] = [];
		const v = this.forms.get(key);
		if (v === undefined) {
			this.pushKnown(key, hits);
			return hits;
		}
		this.pushHits(key, v, hits);
		// "Kanssaan" is of "kanssa" too, not only of an old "kanssata".
		if (hits.every((h) => norm(h.lemma) !== key && this.rec(h.id).source > WIKT)) {
			const old = hits.length;
			this.pushKnown(key, hits);
			hits.push(...hits.splice(0, old));
		}
		const isForm = (h: Hit) => Number(norm(h.lemma) !== key);
		return hits.sort((a, b) => isForm(a) - isForm(b));
	}

	/** search gives the hits of a query and whether they are only close to it. */
	search(q: string): [Hit[], boolean] {
		const key = norm(q);
		if (!key) return [[], false];
		const hits = this.exact(key);
		this.forms.starting(key, (form, v) => {
			const isMore = hits.length < MOST_HITS;
			if (isMore) this.pushHits(form, v, hits);
			return isMore;
		});
		if (hits.length) {
			for (const h of hits) if (norm(h.lemma).startsWith(key)) h.form = h.lemma;
			return [hits, false];
		}
		const n = runes(key);
		if (n < 3) return [hits, true];
		const found: [number, number, string, number][] = [];
		this.forms.near(key, n >= 6 ? 2 : 1, (form, v, edits) => found.push([edits, Number(this.lemmaKeys.get(form) === undefined), form, v]));
		found.sort((a, b) => a[0] - b[0] || a[1] - b[1] || order(a[2], b[2]));
		for (const [, , form, v] of found) {
			if (hits.length >= MOST_HITS) break;
			this.pushHits(form, v, hits);
		}
		return [hits.slice(0, MOST_HITS), true];
	}

	/** near gives the forms at most d edits, 1 or 2, from w. */
	near(w: string, d: number): string[] {
		const out: string[] = [];
		this.forms.near(norm(w), d, (form) => out.push(form));
		return out;
	}

	/** complete calls f with each lemma that starts with a text, in order and as they are looked up, and its first entry. */
	complete(start: string, f: (lemma: string, id: number) => void): void {
		this.lemmaKeys.starting(start, (lemma, id) => {
			f(lemma, id);
			return true;
		});
	}

	byLemma(lemma: string): number[] {
		const key = norm(lemma);
		return this.lookupAll(key).filter((id) => norm(this.rec(id).lemma) === key);
	}

	lookupAll(form: string): number[] {
		return this.looked.get(norm(form), (key) => {
			const v = this.forms.get(key);
			return v === undefined ? [] : this.ids(v);
		});
	}

	/** around gives the entries that w may be an unlisted form of. */
	around(w: string): number[] {
		const ids = [...this.lookupAll(w)];
		const most = Math.min(LONGEST_END, runes(w) - 2);
		for (let n = 1; n <= most; n++) {
			const stem = this.forms.walk(strip(w, n));
			if (!stem) continue;
			for (const end of STEM_ENDS) {
				const place = this.forms.walk(end, stem);
				const v = place && this.forms.value(place);
				if (v !== undefined) ids.push(...this.ids(v));
			}
		}
		return unique(ids);
	}

	/** known gives the entries w is some form of, listed or not. */
	known(w: string): number[] {
		return this.made.get(norm(w), (key) => entriesOf(this, key));
	}

	/** isListed is true of all forms in the index, also those of no entry. */
	isListed(form: string): boolean {
		return this.forms.get(norm(form)) !== undefined;
	}

	/** lookup gives the entries form is a form of, from the best source that has any. */
	lookup(form: string): number[] {
		const all = this.lookupAll(form);
		if (!all.length) return all;
		const key = norm(form);
		const ranks = all.map((id) => {
			const { source, lemma } = this.rec(id);
			return source <= WIKT ? source : norm(lemma) === key ? 2 : 3;
		});
		const best = Math.min(...ranks);
		return best < 3 ? all.filter((_, i) => ranks[i] === best) : [];
	}

	/** allForms gives every form of an entry, with the cases of a verb's participles. */
	allForms(id: number): Forms {
		return this.inflected.get(id, () => fullForms(this.rec(id)));
	}

	/** analyse finds what a word is a form of, also with a possessive suffix or a clitic. */
	analyse(word: string): Analysis[] {
		return this.analysed.get(norm(word), (w) => this.analyseNew(w));
	}

	private analyseNew(w: string): Analysis[] {
		const found = this.analyseBare(w, "");
		if (found.length) return found;
		for (const [clitic, front] of CLITICS) {
			for (const end of unique([clitic, front])) {
				const stem = before(w, end);
				if (stem === undefined || bytes(stem) < 2) continue;
				const found = this.analyseBare(stem, clitic);
				if (found.length) return found;
			}
		}
		return [];
	}

	private analyseBare(w: string, clitic: string): Analysis[] {
		const out: Analysis[] = [];
		for (const id of this.lookup(w)) {
			const tags = this.tagsOf(id, (_, text) => norm(text) === w);
			if (tags.length) out.push({ id, tags, possessive: "", clitic });
		}
		return out.length ? out : this.analysePossessive(w, clitic);
	}

	/** tagsOf gives the tags of the forms of an entry that f is true of, without those that repeat the one before. */
	private tagsOf(id: number, f: (tag: number, text: string) => boolean): number[] {
		const { tags, texts } = this.allForms(id);
		const out: number[] = [];
		for (let i = 0; i < tags.length; i++) if (tags[i] !== out[out.length - 1] && f(tags[i], texts[i])) out.push(tags[i]);
		return out;
	}

	analysePossessive(w: string, clitic: string): Analysis[] {
		const possessive = possessiveOf(w);
		if (!possessive) return [];
		const stems = possessiveStems(w);
		if (w.endsWith("en")) stems.push(w.slice(0, -2));
		const ids = stems.flatMap((s) => {
			// The last two are for words that are always plural: "opintonsa".
			const tries = ["", "n", "na", "nä", "t", "jen"].map((end) => s + end);
			if (s.endsWith("e")) tries.push(`${s.slice(0, -1)}i`);
			return tries.flatMap((t) => this.lookup(t));
		});
		const out: Analysis[] = [];
		for (const id of unique(ids)) {
			const all = this.allForms(id);
			const tags = this.tagsOf(id, (tag, text) => {
				const s = spell(all, tag, text, { possessive, clitic: "" });
				return s !== undefined && (norm(s) === w || isLongThird(s, w));
			});
			if (tags.length) out.push({ id, tags, possessive, clitic });
		}
		return out;
	}

	/** parts takes a compound in the dictionary apart. */
	parts(id: number): Part[] {
		const { lemma, pos, cut } = this.rec(id);
		if (pos & ABBR) return [];
		const whole = norm(lemma);
		if (!cut) return pos === SUBST ? this.guess(whole, SUBST, true, MAX_PARTS) : [];
		const [front, head] = [norm(lemma.slice(0, cut)), norm(lemma.slice(cut))];
		let parts = this.join(front, head, 2, 3, SUBST | ADJ | VERB, true, 2);
		if (!parts.length) parts = this.guess(whole, SUBST | ADJ, true, 2);
		return parts.length ? parts : this.join(front, head, 2, 3, SUBST | ADJ, true, MAX_PARTS);
	}

	/** partsOfUnknown takes a compound missing from the dictionary apart. */
	partsOfUnknown(word: string): Part[] {
		const w = norm(word);
		return this.lookup(w).length ? [] : this.guess(w, SUBST | ADJ, false, MAX_PARTS);
	}

	/**
	 * isCompound is true of modifiers followed by a form of a noun or
	 * adjective, which may have a possessive suffix or clitic.
	 */
	isCompound(word: string): boolean {
		const w = norm(word);
		if (hasSpace(w)) return false;
		for (const [a, head] of splits(w)) {
			const front = trimEnd(a);
			if (runes(front) < 2 || runes(head) < GUESS_MIN || !this.isNominal(head)) continue;
			if (this.modifier(front) !== undefined || this.isNumeral(front) || this.modifierParts(front, MAX_PARTS - 1).length) return true;
		}
		return false;
	}

	/** isNominal is true of a form of a noun or adjective, or of a participle or noun made of a verb. */
	private isNominal(w: string): boolean {
		return this.analyse(w).some(({ id, tags }) => {
			const { pos } = this.rec(id);
			return pos === 0 || (pos & (SUBST | ADJ)) !== 0 || tags.some((t) => formOf(t) === F.INF4 || isParticiple(formOf(t)));
		});
	}

	/** isNumeral is true of a form of a numeral, which a compound numeral starts with in the same case as it ends: "kahteenkymmeneen". */
	private isNumeral(w: string): boolean {
		return this.lookupAll(w).some((id) => this.rec(id).pos & NUM);
	}

	private guess(w: string, pos: number, isBase: boolean, most: number): Part[] {
		if (hasSpace(w)) return [];
		for (const [front, head] of splits(w)) {
			if (NO_HEADS.has(head)) continue;
			const parts = this.join(front, head, GUESS_MIN, GUESS_MIN, pos, isBase, most);
			if (parts.length) return parts;
		}
		return [];
	}

	private join(a: string, head: string, minFront: number, minHead: number, pos: number, isBase: boolean, most: number): Part[] {
		const front = trimEnd(a);
		if (most < 2 || runes(front) < minFront || runes(head) < minHead) return [];
		let ids = isBase ? this.byLemma(head) : this.lookup(head);
		if (!ids.length && !isBase) ids = this.known(head);
		const lemma = this.pick(ids, (r) => r.pos === 0 || (r.pos & pos) !== 0);
		if (lemma === undefined) return [];
		const parts = this.modifiers(front, most - 1);
		return parts.length ? [...parts, { surface: head, lemma }] : [];
	}

	private modifiers(w: string, most: number): Part[] {
		const lemma = this.modifier(w);
		return lemma === undefined ? this.modifierParts(w, most) : [{ surface: w, lemma }];
	}

	private modifierParts(w: string, most: number): Part[] {
		if (most < 2) return [];
		for (const [front, b] of splits(w)) {
			const a = trimEnd(front);
			if (runes(a) < GUESS_MIN || runes(b) < GUESS_MIN) continue;
			const lemma = this.modifier(b);
			if (lemma === undefined) continue;
			const parts = this.modifiers(a, most - 1);
			if (parts.length) return [...parts, { surface: b, lemma }];
		}
		return [];
	}

	/** modifier gives the lemma of a word that can start a compound: a base form, a genitive, or "ihmis" of "ihminen". */
	private modifier(w: string): string | undefined {
		const isNoVerb = (r: Rec) => !(r.pos & (VERB | NEG));
		const isForm = (id: number, forms: number[], w: string) => forms.some((f) => this.allForms(id).of(f).some((x) => norm(x) === w));
		const base = this.pick(this.byLemma(w), isNoVerb);
		if (base !== undefined) return base;
		if (w.endsWith("s")) {
			const nen = `${w.slice(0, -1)}nen`;
			const ids = [...this.byLemma(nen), ...this.lookup(nen).filter((id) => isForm(id, [F.INF4], nen))];
			const lemma = this.pick(ids, () => true);
			if (lemma !== undefined) return lemma;
		}
		const ids = this.lookup(w).filter((id) => isNoVerb(this.rec(id)) && isForm(id, [F.GEN_SG, F.GEN_PL], w));
		return this.pick(ids, () => true);
	}

	private pick(ids: number[], isKept: (r: Rec) => boolean): string | undefined {
		return ids.map((id) => this.rec(id)).find((r) => isKept(r) && !(r.pos & ABBR) && !hasUpper(r.lemma))?.lemma;
	}

	/** name gives w written as a name, if it is only ever a form of a name: "Helsingissä" for "helsingissä", "EU" for "eu". */
	name(w: string): string | undefined {
		const lemmas = this.lookupAll(w).map((id) => this.rec(id).lemma);
		if (!lemmas.length || !lemmas.every(startsUpper)) return;
		return lemmas.every((l) => hasUpper(afterFirst(l))) ? upperAll(w) : upperFirst(w);
	}

	/** isEmpty is true of words that say little on their own. */
	isEmpty(id: number): boolean {
		const { pos, lemma } = this.rec(id);
		return (pos & (PRON | CONJ | NEG | PREP | POSTP)) !== 0 || EMPTY.has(lemma);
	}

	/** lemmas gives what a word can be a form of, unless it says little. */
	lemmas(word: string): string[] {
		const ids = this.analyse(word).map((a) => a.id);
		if (ids.some((id) => this.isEmpty(id))) return [];
		return unique(ids.map((id) => norm(this.rec(id).lemma))).sort(order);
	}

	/** posOf gives all that a lemma can be. */
	posOf(lemma: string): number {
		return this.byLemma(lemma).reduce((pos, id) => pos | this.rec(id).pos, 0);
	}

	/** split takes a word missing from the dictionary apart, if its end is a noun or adjective. */
	split(w: string): [string, string] {
		if (this.posOf(w)) return ["", w];
		for (const [a, b] of splits(w)) if (bytes(a) > 2 && bytes(b) > 3 && this.posOf(b) & (SUBST | ADJ)) return [a, b];
		return ["", w];
	}

	/** inPerson turns "itsensä" to "itseni". */
	inPerson(w: string, possessive: string): string | undefined {
		const verb = before(w, "kseen");
		if (verb !== undefined && this.analyse(verb).some((a) => a.tags.includes(F.INF1))) return `${verb}kse${possessive}`;
		if (this.analyse(w).some((a) => !a.possessive)) return;
		const a = this.analysePossessive(w, "").find((a) => a.possessive === "nsa");
		if (!a) return;
		const all = this.allForms(a.id);
		return spell(all, a.tags[0], all.first(a.tags[0])!, { possessive, clitic: a.clitic });
	}
}

/** splits gives each way to cut w in two. */
export function splits(w: string): [string, string][] {
	const out: [string, string][] = [];
	for (let i = first(w).length; i < w.length; i += first(w.slice(i, i + 2)).length) out.push([w.slice(0, i), w.slice(i)]);
	return out;
}

/** possessiveStems gives what is left of a word without a possessive suffix. */
export function possessiveStems(w: string): string[] {
	const out: string[] = [];
	for (const end of ["ni", "si", "mme", "nne"]) if (w.endsWith(end)) out.push(w.slice(0, -end.length));
	if (/ns[aä]$/.test(w)) out.push(w.slice(0, -3), w.slice(0, -2));
	if (/[aä]n$/.test(w)) {
		const x = w.slice(0, -2);
		if (isVowel(last(x)) && last(x) !== "å") out.push(x);
	}
	return out;
}

function possessiveOf(w: string): string | undefined {
	return w.match(/(ni|si|mme|nne)$/)?.[1] ?? (/(ns[aä]|[aäe]n)$/.test(w) ? "nsa" : undefined);
}

/** isLongThird is true if w is short with -nsa in place of -an. */
function isLongThird(short: string, w: string): boolean {
	return w.length > 3 && /ns[aä]$/.test(w) && strip(short, 2) === w.slice(0, -3);
}
