/** Finds the words of a sentence that sayings and slang can stand for. */

import wrongRows from "../text/wrong.txt" with { type: "text" };
import type { App } from "./app.ts";
import type { Analysis } from "./dict.ts";
import { isNamed } from "./lines.ts";
import {
	ADJ, ADV, CASES, F, NEG, NUM, POSTP, PREP, PRON, SUBST, VERB, caseOf, formOf, isCommand, isFinite, isParticiple, isPotential, isVerb, nameOf, personOf,
	plainForms, spec, spell, tagOf,
} from "./morph.ts";
import { last, matchCase, norm, order, runes, startsUpper, strip, trimEnd, words, type Span } from "./text.ts";
import { inflect } from "./thesaurus.ts";
import type { Idiom, Lexicon } from "./words.ts";

const MOST_OPTIONS = 48;
export const NEGATIONS = new Set(
	"en et ei emme ette eivät enkä etkä eikä emmekä ettekä eivätkä älä älkää älköön älkäämme älkööt".split(" "),
);
const INTRANSITIVE = new Set(
	(
		"olla tulla mennä nousta jäädä käydä alkaa lähteä päästä juosta hiihtää kävellä painella painua kulkea seistä istua nukkua maata"
	).split(" "),
);
/** WRONG are the words that a verb belongs with. */
const WRONG = new Map(
	wrongRows
		.trim()
		.split("\n")
		.map((l) => {
			const [verb, ...rest] = l.split(" ");
			return [verb, new Set(rest)];
		}),
);
const JOINING = new Set(["ja", "tai", "sekä"]);
const MEASURES = new Set(["liian", "kovin", "niin", "yhtä", "näin"]);

/** Swap is a part of a text and what could stand for it. */
export interface Swap {
	from: number;
	to: number;
	lemma: string;
	options: Option[];
	/** own is how many of the first options are in the tone asked for, and dark how many of the next are for the dead. */
	own: number;
	dark: number;
	isDeed: boolean;
}

/** Option has a key that names it however it is inflected. */
export interface Option {
	text: string;
	key: string;
}

/** Tone is what lexicons to take sayings from: those asked for, those for the dead and the rest. */
export interface Tone {
	own: Lexicon[];
	dark?: Lexicon;
	rest: Lexicon[];
	isClean: boolean;
}

/** At is a word of a text. */
class At {
	readonly text: string;
	readonly k: number;
	readonly found: Analysis[][];
	private spans: Span[];

	constructor(text: string, spans: Span[], found: Analysis[][], k: number) {
		this.text = text;
		this.spans = spans;
		this.found = found;
		this.k = k;
	}

	get from(): number {
		return this.spans[this.k][0];
	}

	get to(): number {
		return this.spans[this.k][1];
	}

	word(k = this.k): string {
		return this.text.slice(...this.spans[k]);
	}

	/** gap gives what is between word k and the next, if there is one. */
	gap(k: number): string | undefined {
		return k >= 0 && k + 1 < this.spans.length ? this.text.slice(this.spans[k][1], this.spans[k + 1][0]) : undefined;
	}

	/** follows tells where the words of then end, if they come next. */
	follows(then: string[]): number | undefined {
		const end = this.spans[this.k + then.length]?.[1];
		if (end === undefined || !then.every((w, i) => norm(this.word(this.k + 1 + i)) === w)) return;
		return /[.,;!?\n]/.test(this.text.slice(this.from, end)) ? undefined : end;
	}

	clause(): Span {
		const isBroken = (i: number) => /[,.!?;:\n]/.test(this.gap(i)!);
		let [from, to] = [this.k, this.k];
		while (from > 0 && !isBroken(from - 1)) from--;
		while (to + 1 < this.spans.length && !isBroken(to)) to++;
		return [from, to + 1];
	}
}

/** Context is what the clause around a word has. */
interface Context {
	isFinite: boolean;
	isBeing: boolean;
	not?: string;
}

/** Sense is what a word means where it stands. */
interface Sense {
	lemma: string;
	readings: Analysis[];
	context: Context;
	isAdjective: boolean;
	isAfterAdverb: boolean;
}

const BEING = new Map<string, number>(
	Object.entries({
		...{ olen: F.PRES_1SG, olet: F.PRES_2SG, on: F.PRES_3SG, olemme: F.PRES_1PL, olette: F.PRES_2PL, ovat: F.PRES_3PL },
		...{ olin: F.PAST_1SG, olit: F.PAST_2SG, oli: F.PAST_3SG, olimme: F.PAST_1PL, olitte: F.PAST_2PL, olivat: F.PAST_3PL },
		...{ olisin: F.COND_1SG, olisit: F.COND_2SG, olisi: F.COND_3SG, olisimme: F.COND_1PL, olisitte: F.COND_2PL, olisivat: F.COND_3PL },
		...{ ollaan: F.PRES_PASS, oltiin: F.PAST_PASS },
	}),
);
/** toBe gives the form of "olla" that a word is. */
export const toBe = (w: string) => BEING.get(w);

/** certain gives the finite form a word is in, if it can be nothing else. */
export function certain(found: Analysis[]): number | undefined {
	let out: number | undefined;
	for (const { tags } of found) {
		for (const t of tags) {
			if (isFinite(t)) out ??= t;
			else if (formOf(t) !== F.INS_PL && !isCommand(formOf(t)) && !isPotential(formOf(t))) return;
		}
	}
	return out;
}

const isInstructiveTag = (t: number) => formOf(t) === F.INS_PL || caseOf(t) === F.INS_PL;

export function isInstructive(before: Analysis[], now: Analysis[]): boolean {
	const isAny = (found: Analysis[]) => found.some((a) => a.tags.some(isInstructiveTag));
	return isAny(before) && isAny(now);
}

const seisoa = (lemma: string) => norm(lemma).replaceAll("seistä", "seisoa");

function objectCase(f: number, isNegated: boolean): number {
	if (isNegated || f === F.PCP_NEG || f === F.INF3_ABE) return F.PAR_SG;
	return nameOf(f).includes("pass") || [F.IMP_2SG, F.IMP_1PL, F.IMP_2PL].includes(f) ? F.NOM_SG : F.GEN_SG;
}

const OWNERS: Record<string, string> = { "1sg": "ni", "2sg": "si", "1pl": "mme", "2pl": "nne" };
const NEGATED: Record<string, string> = { en: "ni", et: "si", älä: "si", emme: "mme", älkäämme: "mme", ette: "nne", älkää: "nne" };

/** owner is the possessive suffix that goes with a verb. */
function owner(f: number, not: string | undefined): string | undefined {
	return not === undefined ? OWNERS[nameOf(f).split(".").at(-1)!] : NEGATED[not.replace(/(kä)+$/, "")];
}

/** closes is true if a clause ends before rest. */
function closes(rest: string): boolean {
	return !rest || /^([.!?;\n]|,? (ja|mutta) |,(?! (että|koska|joka|jotka) ))/.test(rest);
}

/** settle puts the likely form of a word first. */
function settle(a: Analysis, isOther: boolean): Analysis {
	const tags = [...a.tags].sort((a, b) => Number(isPotential(formOf(a))) - Number(isPotential(formOf(b))));
	// After another finite form an infinitive is likelier.
	const isLater = (t: number) => Number((formOf(t) === F.INF1) !== isOther);
	if (tags.includes(F.INF1) && tags.includes(F.PRES_3SG)) tags.sort((a, b) => isLater(a) - isLater(b));
	return { ...a, tags };
}

/** meant finds the one word a form most likely is of, and its readings. */
export function meant({ ix, ex }: App, word: string, found: Analysis[]): [string, Analysis[]] | undefined {
	const being = toBe(norm(word));
	if (being !== undefined) return ["olla", [{ id: 0, tags: [being], possessive: "", clitic: "" }]];
	if (found.some((a) => ix.isEmpty(a.id))) return;
	const isRare = (t: number) => isInstructiveTag(t) || isPotential(formOf(t));
	const common = new Map<string, Analysis[]>();
	for (const a of found) {
		if (a.tags.every(isRare)) continue;
		const lemma = seisoa(ix.rec(a.id).lemma);
		common.set(lemma, [...(common.get(lemma) ?? []), a]);
	}
	const by = [...common.keys()].map((lemma) => ({ lemma, n: common.size > 1 ? ex.count(lemma) : 0 }));
	by.sort((a, b) => b.n - a.n || order(a.lemma, b.lemma));
	if (!by.length || (by.length > 1 && by[0].n < 2 * by[1].n + 1)) return;
	const isNoun = (a: Analysis) => Number(!isVerb(ix.rec(a.id)));
	return [by[0].lemma, common.get(by[0].lemma)!.sort((a, b) => isNoun(a) - isNoun(b))];
}

/** better inflects a comparative. */
const better = (w: string, f: number) => plainForms(w, spec(16, "H")).first(f);

/** agree puts an adjective, or what is used as one, in the form of a. */
export function agree(app: App, w: string, a: Analysis): string | undefined {
	const { ix } = app;
	const inCase = formOf(a.tags[0]);
	const pos = ix.posOf(w);
	if (pos & (ADJ | PRON)) return inflect(app, w, pos & (ADJ | PRON), a)[0];
	if (pos) return;
	const found = ix.analyse(w);
	if (w.endsWith("mpi") && !found.length && ix.lookup(w).length) return better(w, inCase);
	for (const { id, tags } of found) {
		const participle = tags.find((t) => isParticiple(formOf(t)) && caseOf(t) === F.NOM_SG);
		const form = participle === undefined ? undefined : ix.allForms(id).first(tagOf(formOf(participle), inCase));
		if (form !== undefined) return form;
	}
}

interface Thing {
	form: string;
	isNoun: boolean;
	isGenitive: boolean;
}

/** object puts a word in the case c, which is singular. */
function object({ ix }: App, w: string, c: number): Thing | undefined {
	const found = ix.analyse(w);
	const end = w.match(/(mpi|mman|mmän)$/)?.[1];
	if (end && !found.length && ix.lookup(w).length) {
		const form = better(`${w.slice(0, -end.length)}mpi`, c);
		return form === undefined ? undefined : { form, isNoun: false, isGenitive: end !== "mpi" };
	}
	if (found.some((a) => ix.rec(a.id).pos & (ADV | PREP | POSTP))) return;
	const isAny = (...f: number[]) => found.some((a) => a.tags.some((t) => f.includes(caseOf(t) || formOf(t))));
	const isGenitive = isAny(F.GEN_SG) && !isAny(F.NOM_SG, F.NOM_PL);
	for (const a of found) {
		const { pos } = ix.rec(a.id);
		for (const t of a.tags) {
			const isMade = isParticiple(formOf(t));
			const form = isMade ? caseOf(t) : formOf(t);
			if ((!isMade && !(pos & (SUBST | ADJ))) || ![F.NOM_SG, F.GEN_SG, F.NOM_PL].includes(form)) continue;
			const now = form !== F.NOM_PL ? c : c === F.GEN_SG ? F.NOM_PL : c + CASES;
			const tag = isMade ? tagOf(formOf(t), now) : now;
			const all = ix.allForms(a.id);
			const text = all.first(tag);
			if (text === undefined) continue;
			const said = spell(all, tag, text, a);
			return said === undefined ? undefined : { form: said, isNoun: !isMade && !(pos & ADJ), isGenitive };
		}
	}
}

function isNominal({ ix }: App, w: string): boolean {
	return ix.analyse(w).some((a) => a.tags.some((t) => isParticiple(formOf(t))) || (ix.rec(a.id).pos & (SUBST | ADJ)) !== 0);
}

/** say puts an idiom in the form that word, a form of about, is in. */
function say(app: App, i: Idiom, word: string, about: string, a: Analysis, not: string | undefined): string | undefined {
	if (i.like) {
		// A new word inflects as one that is known.
		const s = say(app, { ...i, phrase: [i.like], then: [], like: "" }, norm(word), about, a, not);
		let [like, own] = [i.like, i.phrase[0]];
		while (runes(like) > 1 && own && last(like) === last(own)) [like, own] = [strip(like, 1), strip(own, 1)];
		return s?.startsWith(like) ? matchCase(word, own + s.slice(like.length)) : undefined;
	}
	const [tag] = a.tags;
	if ((i.way === "verb" || i.way === "double") && isParticiple(formOf(tag)) && caseOf(tag)) return;
	const p = phrase(app, i, word, about, a, not);
	return p && matchCase(word, p.join(" "));
}

function phrase(app: App, { phrase, way }: Idiom, word: string, about: string, a: Analysis, not: string | undefined): string[] | undefined {
	switch (way) {
		case "double": {
			const second = inflect(app, phrase[1], VERB, a)[0];
			if (second === undefined) return;
			const person = personOf(formOf(a.tags[0]));
			return person !== undefined && person < 6 ? [phrase[0], second, ...phrase.slice(2)] : [second];
		}
		case "simile":
			return [norm(word), ...phrase.slice(1)];
		case "verb":
			return verbPhrase(app, phrase, word, about, a, not);
		case "noun":
			return nounPhrase(app, phrase, a);
		case "fixed":
			return phrase;
	}
}

function verbPhrase(app: App, phrase: string[], word: string, about: string, a: Analysis, not: string | undefined): string[] | undefined {
	const { ix } = app;
	const form = formOf(a.tags[0]);
	const asVerb = (w: string) => inflect(app, w, VERB, a)[0];
	const [verb] = phrase;
	let first = norm(word);
	if (verb !== about) {
		first = asVerb(verb);
		if (first === undefined) return;
		if (first === "olee") first = "on";
		if (first === "olevat" && form === F.PRES_3PL) first = "ovat";
	}
	let rest = phrase.slice(1);
	if (!INTRANSITIVE.has(verb)) rest = objects(app, rest, objectCase(form, not !== undefined));
	for (let k = 1; k < rest.length; k++) {
		if (rest[k - 1] !== "ja" || !(ix.posOf(rest[k]) & VERB)) continue;
		rest[k] = asVerb(rest[k]);
		if (rest[k] === undefined) return;
	}
	const own = owner(form, not);
	return [first, ...(own ? rest.map((w) => ix.inPerson(w, own) ?? w) : rest)];
}

/** objects puts the object of a verb, which comes first, in the case c. */
function objects(app: App, words: string[], c: number): string[] {
	const out = [...words];
	for (let k = 0; k < words.length; k++) {
		const o = object(app, words[k], c);
		if (!o) break;
		out[k] = o.form;
		if (!o.isNoun) continue;
		return o.isGenitive && k + 1 < words.length && isNominal(app, words[k + 1]) ? [...words] : out;
	}
	return out;
}

function nounPhrase(app: App, phrase: string[], a: Analysis): string[] | undefined {
	const { ix } = app;
	if (phrase.length > 1 && a.possessive && a.tags.length > 1) return;
	const words = phrase.slice(0, -1);
	const [start, base] = ix.split(phrase[phrase.length - 1]);
	const head = ix.posOf(base) & SUBST ? inflect(app, base, SUBST, a)[0] : agree(app, base, a);
	if (head === undefined) return;
	const bare = { ...a, possessive: "", clitic: "" };
	const out = [start + head];
	for (const w of words.reverse()) {
		let [start, base] = ["", w];
		let s = agree(app, base, bare);
		if (s === undefined) {
			[start, base] = ix.split(w);
			s = agree(app, base, bare);
		}
		if (s === undefined && base.endsWith("nen")) return;
		out.unshift(s === undefined ? w : start + s);
	}
	return out;
}

/** isCounted is true if a number comes next. */
function isCounted({ ix }: App, rest: string): boolean {
	if (/^ \d/.test(rest)) return true;
	const w = trimEnd(rest.match(/^ (\p{Alphabetic}[\p{Alphabetic}-]*)/u)?.[1] ?? "");
	const isNumber = (pos: number) => (pos & NUM) !== 0 && !(pos & (PRON | SUBST));
	return w !== "" && ix.analyse(w).some((a) => isNumber(ix.rec(a.id).pos));
}

function around({ ix }: App, at: At): Context {
	const [from, to] = at.clause();
	const isVerbal = (t: number) => !caseOf(t) && (isFinite(t) || isPotential(t) || isCommand(t));
	const c: Context = { isFinite: false, isBeing: false };
	c.isFinite = at.found.slice(from, to).some((found, i) => from + i !== at.k && found.some((a) => ix.rec(a.id).pos & NEG || a.tags.every(isVerbal)));
	if (at.k > from && !c.isFinite && JOINING.has(norm(at.word(at.k - 1)))) {
		for (let j = at.k - 2; j >= from; j--) {
			const verbs = at.found[j].filter((a) => isVerb(ix.rec(a.id)));
			if (!verbs.length) continue;
			c.isFinite = verbs.every((a) => a.tags.length === 1 && a.tags[0] === F.INF1);
			break;
		}
	}
	for (let j = from; j < at.k; j++) {
		const w = norm(at.word(j));
		if (NEGATIONS.has(w)) c.not = w;
		c.isBeing ||= toBe(w) !== undefined;
	}
	return c;
}

/** role guesses the case of a word with a possessive suffix, in which many cases look the same. */
function role({ ix }: App, at: At): number | undefined {
	const { k } = at;
	if (at.gap(k) === " ") {
		const word = norm(at.word(k + 1));
		const next = at.found[k + 1];
		const being = toBe(word);
		const isOf = (person: number) =>
			being === undefined ? next.some((a) => a.tags.some((t) => isFinite(t) && personOf(t) === person)) : personOf(being) === person;
		if (word === "ei" || isOf(2)) return F.NOM_SG;
		if (word === "eivät" || isOf(5)) return F.NOM_PL;
		if (next.some((a) => ix.rec(a.id).pos & (POSTP | SUBST))) return F.GEN_SG;
	}
	for (let j = k - 1; j >= at.clause()[0]; j--) {
		const f = certain(at.found[j]);
		if (f !== undefined) return [0, 3].includes(personOf(f)!) ? F.GEN_SG : F.NOM_SG;
	}
}

function senseOf(app: App, at: At, known: number | undefined): Sense | undefined {
	const { ix } = app;
	const found = meant(app, at.word(), at.found[at.k]);
	if (!found) return;
	const [lemma, all] = found;
	const context = around(app, at);
	const readings = all.map((a) => {
		const one = settle(a, context.isFinite);
		if (known !== undefined && one.tags.includes(known)) one.tags = [known];
		if (one.possessive && one.tags.length > 1) {
			const f = role(app, at);
			if (f !== undefined && one.tags.includes(f)) one.tags = [f];
		}
		return one;
	});
	const isAfterAdverb = at.k > 0 && at.found[at.k - 1].some((a) => ix.rec(a.id).pos & ADV);
	return { lemma, readings, context, isAdjective: (ix.posOf(lemma) & ADJ) !== 0, isAfterAdverb };
}

/** isTied is true if a verb belongs with a word that follows, as in "ottaa huomioon". */
function isTied(at: At, lemma: string): boolean {
	const words = WRONG.get(lemma);
	if (!words) return false;
	const [, to] = at.clause();
	for (let j = at.k + 1; j < to; j++) if (words.has(norm(at.word(j)))) return true;
	return false;
}

/** add puts an option in a swap. One for more words of the text takes the place of the others. */
function add(swap: Swap, to: number, option: Option): void {
	if (to > swap.to) {
		swap.options = [];
		swap.to = to;
	}
	if (swap.options.length < MOST_OPTIONS && !swap.options.some((o) => o.text === option.text)) swap.options.push(option);
}

function addFixed(l: Lexicon, at: At, isClean: boolean, swap: Swap): void {
	const word = at.word();
	for (const x of l.fixed(norm(word))) {
		const to = at.follows(x.then);
		if (to === undefined || to < swap.to || (isClean && x.isRude)) continue;
		const s = matchCase(word, x.instead);
		add(swap, to, { text: at.text[to] === " " ? s : s.replace(/,+$/, ""), key: x.instead });
	}
}

function addIdioms(app: App, l: Lexicon, at: At, sense: Sense, isClean: boolean, swap: Swap): void {
	const word = at.word();
	const { not, isBeing } = sense.context;
	const { isAfterAdverb, isAdjective } = sense;
	for (const i of l.idioms(sense.lemma)) {
		const to = at.follows(i.then);
		if (to === undefined || to < swap.to || (isClean && i.isRude)) continue;
		const isSimile = i.phrase.includes("kuin") || i.phrase.includes("niin");
		if (isSimile && (not !== undefined || !closes(at.text.slice(to)))) continue;
		if (i.way === "noun" && i.phrase.length > 1 && isAdjective && isAfterAdverb) continue;
		if (i.way === "simile" && (!isBeing || isAfterAdverb)) continue;
		for (const r of sense.readings) {
			const s = say(app, i, word, sense.lemma, r, not);
			if (s === undefined) continue;
			const isLong = i.way === "double" && s.includes(" ");
			add(swap, to, { text: isLong ? matchCase(word, s.slice(s.lastIndexOf(" ") + 1)) : s, key: i.phrase.join(" ") });
			break;
		}
	}
}

function swapOf(app: App, at: At, tone: Tone, known: number | undefined): Swap | undefined {
	const { ix } = app;
	const word = at.word();
	const key = norm(word);
	const gap = at.gap(at.k - 1);
	const isStart = gap === undefined || /[.!?\n:"”]/.test(gap);
	if (isStart ? isNamed(key) : startsUpper(word) && /\p{Lowercase}/u.test(word)) return;
	if (isCounted(app, at.text.slice(at.to)) || (at.k > 0 && isInstructive(at.found[at.k - 1], at.found[at.k]))) return;
	const isMeasured = at.k > 0 && MEASURES.has(norm(at.word(at.k - 1)));
	const sense = senseOf(app, at, known);
	if (sense && isTied(at, sense.lemma)) return;
	const isDeed = sense !== undefined && isVerb(ix.rec(sense.readings[0].id));
	const swap: Swap = { from: at.from, to: at.to, lemma: sense?.lemma ?? key, options: [], own: 0, dark: 0, isDeed };
	const addAll = (lexicons: Lexicon[]) => {
		for (const l of lexicons) {
			if (!isMeasured) addFixed(l, at, tone.isClean, swap);
			if (sense) addIdioms(app, l, at, sense, tone.isClean, swap);
		}
		return swap.options.length;
	};
	swap.own = addAll(tone.own);
	swap.dark = Math.max(0, addAll(tone.dark ? [tone.dark] : []) - swap.own);
	addAll(tone.rest);
	const was = norm(at.text.slice(at.from, swap.to));
	const same = swap.options.findIndex((o) => norm(o.text) === was);
	if (same >= 0) {
		swap.options.splice(same, 1);
		if (same < swap.own) swap.own--;
	}
	swap.own = Math.min(swap.own, swap.options.length);
	return swap.options.length ? swap : undefined;
}

/** swaps finds what could be swapped in a text. known has the forms of some verbs, by where they start. */
export function swaps(app: App, text: string, tone: Tone, known: Map<number, number>): Swap[] {
	const spans = words(text);
	const found = spans.map((s) => app.ix.analyse(text.slice(...s)));
	const out: Swap[] = [];
	spans.forEach(([from], k) => {
		if (from < (out.at(-1)?.to ?? 0)) return;
		const swap = swapOf(app, new At(text, spans, found, k), tone, known.get(from));
		if (swap) out.push(swap);
	});
	return out;
}
