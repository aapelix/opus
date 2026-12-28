/** Finds the words of a sentence that sayings and slang can stand for. */

import rareRows from "../text/rare.txt" with { type: "text" };
import wrongRows from "../text/wrong.txt" with { type: "text" };
import type { App } from "./app.ts";
import type { Analysis } from "./dict.ts";
import { isNamed } from "./lines.ts";
import {
	ADJ, ADV, CASES, CONJ, F, NEG, NUM, POSTP, PREP, PRON, SUBST, VERB, caseOf, formOf, isCommand, isFinite, isParticiple, isPotential, isVerb, nameOf, personOf,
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
/** RARE are lemmas to forget when a word could be of another one too. */
const RARE = new Set(
	rareRows
		.split("\n")
		.filter((l) => !l.startsWith("#"))
		.flatMap((l) => l.split(" ")),
);
const JOINING = new Set(["ja", "tai", "sekä"]);
const MEASURES = new Set("liian kovin niin yhtä näin kuinka mitä sitä kello klo".split(" "));
const WHITHER = new Set(
	"pois kotiin sisään ulos ylös alas takaisin paikalle sinne tänne tuonne luo luokse kohti perille eteenpäin ohi läpi myöhään aikaisin".split(" "),
);
/** TIMES tell how long something takes, so they are no objects. */
const TIMES = new Set("aika hetki sekunti minuutti tunti päivä yö ilta viikko kuukausi vuosi kesä talvi matka kerta".split(" "));
const OBJECTS = [F.NOM_SG, F.GEN_SG, F.PAR_SG, F.NOM_PL, F.GEN_PL, F.PAR_PL, F.ACC_SG, F.ACC_PL];

/** Swap is a part of a text and what could stand for it. */
export interface Swap {
	from: number;
	to: number;
	text: string;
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

	endOf(k: number): number {
		return this.spans[k][1];
	}

	/** gap gives what is between word k and the next, if there is one. */
	gap(k: number): string | undefined {
		return k >= 0 && k + 1 < this.spans.length ? this.text.slice(this.spans[k][1], this.spans[k + 1][0]) : undefined;
	}

	/** follows tells where the words of then end, if they come next. */
	follows(all: string[]): number | undefined {
		const then = wordsOf(all);
		const end = this.spans[this.k + then.length]?.[1];
		if (end === undefined || !then.every((w, i) => norm(this.word(this.k + 1 + i)) === w)) return;
		return /[.,;!?\n]/.test(this.text.slice(this.from, end)) ? undefined : end;
	}

	/** clauseEnd is where the text of the clause ends. */
	clauseEnd(): number {
		return this.endOf(this.clause()[1] - 1);
	}

	/** isDouble is true if s, put here up to a place, would repeat the word before or after it. */
	isDouble(s: string, to: number): boolean {
		const all = norm(s).split(" ");
		const next = this.spans.findIndex(([from]) => from >= to);
		if (this.gap(this.k - 1) === " " && norm(this.word(this.k - 1)) === all[0]) return true;
		return next > 0 && this.text[to] === " " && norm(this.word(next)) === all.at(-1);
	}

	clause(): Span {
		const isBroken = (i: number) => /[,.!?;:\n]/.test(this.gap(i)!);
		let [from, to] = [this.k, this.k];
		while (from > 0 && !isBroken(from - 1)) from--;
		while (to + 1 < this.spans.length && !isBroken(to)) to++;
		return [from, to + 1];
	}
}

/** Rules start with a colon, and the rest of what follows are words. */
const isRule = (w: string) => w.startsWith(":");
const wordsOf = (then: string[]) => then.filter((w) => !isRule(w));

/** Context is what the clause around a word has. */
interface Context {
	isFinite: boolean;
	isBeing: boolean;
	/** isBare is true of a command, and of a verb after "ei": "syö" is then no third person. */
	isBare: boolean;
	/** person is the possessive suffix that goes with the verb before. */
	person?: string;
	not?: string;
}

type Said = Pick<Context, "not" | "person">;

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

/** likely gives the words a form could well be of, and its readings of each. */
function likely({ ix }: App, word: string, found: Analysis[]): Map<string, Analysis[]> {
	const out = new Map<string, Analysis[]>();
	const being = toBe(norm(word));
	if (being !== undefined) return out.set("olla", [{ id: 0, tags: [being], possessive: "", clitic: "" }]);
	if (found.some((a) => ix.isEmpty(a.id))) return out;
	const isRare = (t: number) => isInstructiveTag(t) || isPotential(formOf(t));
	for (const a of found) {
		if (a.tags.every(isRare)) continue;
		const lemma = seisoa(ix.rec(a.id).lemma);
		out.set(lemma, [...(out.get(lemma) ?? []), a]);
	}
	for (const lemma of [...out.keys()]) if (out.size > 1 && RARE.has(lemma)) out.delete(lemma);
	return out;
}

/** meant finds the one word a form most likely is of, and its readings. */
export function meant(app: App, word: string, found: Analysis[], among = likely(app, word, found)): [string, Analysis[]] | undefined {
	const { ix, ex } = app;
	const by = [...among.keys()].map((lemma) => ({ lemma, n: among.size > 1 ? ex.count(lemma) : 0 }));
	by.sort((a, b) => b.n - a.n || order(a.lemma, b.lemma));
	if (!by.length || (by.length > 1 && by[0].n < 2 * by[1].n + 1)) return;
	const isNoun = (a: Analysis) => Number(!isVerb(ix.rec(a.id)));
	return [by[0].lemma, among.get(by[0].lemma)!.sort((a, b) => isNoun(a) - isNoun(b))];
}

/** isDescribed is true if the word before belongs with a noun in one of the forms. */
function isDescribed({ ix }: App, at: At, forms: number[]): boolean {
	if (at.gap(at.k - 1) !== " ") return false;
	if (at.k > 1 && JOINING.has(norm(at.word(at.k - 1)))) {
		// A noun is joined to one in the same form.
		const cases = forms.filter((t) => t !== F.NOM_SG && t !== F.NOM_PL);
		return inForm(at.found[at.k - 2].filter((a) => !isVerb(ix.rec(a.id))), ...cases);
	}
	const before = at.found[at.k - 1].filter((a) => !isVerb(ix.rec(a.id)));
	const isOwner = before.length > 0 && before.every((a) => a.tags.every((t) => t === F.GEN_SG || t === F.GEN_PL));
	const isDeedOf = (t: number) => isParticiple(formOf(t)) && forms.includes(caseOf(t));
	return isOwner || at.found[at.k - 1].some((a) => a.tags.some(isDeedOf)) || before.some((a) => {
		const { pos } = ix.rec(a.id);
		return a.tags.some((t) => forms.includes(t) && (pos & (ADJ | NUM) || (pos & PRON && t !== F.NOM_SG && t !== F.NOM_PL)));
	});
}

/** resolve tells a verb from a noun by the words around it, where a form could be of both. */
function resolve(app: App, at: At, context: Context): [string, Analysis[]] | undefined {
	const { ix } = app;
	const [word, found] = [at.word(), at.found[at.k]];
	const among = likely(app, word, found);
	const isDeed = (lemma: string) => among.get(lemma)!.some((a) => isVerb(ix.rec(a.id)));
	const verbs = [...among.keys()].filter(isDeed);
	const nouns = [...among.keys()].filter((l) => !isDeed(l));
	if (verbs.length !== 1 || !nouns.length) return meant(app, word, found, among);
	const [verb] = verbs;
	const tags = among.get(verb)!.flatMap((a) => a.tags);
	const forms = nouns.flatMap((l) => among.get(l)!.flatMap((a) => a.tags));
	const isAfterNo = at.k > 0 && at.gap(at.k - 1) === " " && NEGATIONS.has(norm(at.word(at.k - 1)));
	// "Sataa" is of "sata" before what it counts.
	const isCount = at.gap(at.k) === " " && isNaming(app, at.found[at.k + 1]) && nouns.some((l) => ix.posOf(l) & NUM);
	let isVerbal = isAfterNo;
	if (!isAfterNo && !isCount && !tags.every((t) => isParticiple(formOf(t)))) isVerbal = !isDescribed(app, at, forms) && (tags.includes(F.INF1) || !context.isFinite);
	for (const l of isVerbal ? nouns : verbs) among.delete(l);
	return meant(app, word, found, among);
}

/** better inflects a comparative. */
const better = (w: string, f: number) => plainForms(w, spec(16, "H")).first(f);

/** agree puts an adjective, or what is used as one, in the form of a. */
export function agree(app: App, w: string, a: Analysis): string | undefined {
	const { ix } = app;
	const inCase = formOf(a.tags[0]);
	const pos = ix.posOf(w);
	if (pos & (ADJ | PRON)) return inflect(app, w, pos & (ADJ | PRON), a)[0];
	const found = ix.analyse(w);
	if (!pos && w.endsWith("mpi") && !found.length && ix.lookup(w).length) return better(w, inCase);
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

const inForm = (found: Analysis[], ...forms: number[]) => found.some((a) => a.tags.some((t) => forms.includes(t)));

/** isNaming is true of a noun or adjective that is nothing else. */
function isNaming({ ix }: App, found: Analysis[]): boolean {
	const other = ADV | PREP | POSTP | PRON | CONJ | NEG;
	return found.some((a) => ix.rec(a.id).pos & (SUBST | ADJ)) && !found.some((a) => ix.rec(a.id).pos & other) && certain(found) === undefined;
}

/** hasObject is true if the clause has something after word k that could be the object of a verb. */
function hasObject({ ix }: App, at: At, k: number): boolean {
	const [, to] = at.clause();
	for (let j = k + 1; j < to; j++) {
		const found = at.found[j].filter((a) => !isVerb(ix.rec(a.id)));
		if (!found.length || found.some((a) => ix.rec(a.id).pos & (ADV | PREP | POSTP | CONJ | NEG))) continue;
		if (found.some((a) => TIMES.has(ix.rec(a.id).lemma)) || !inForm(found, ...OBJECTS)) continue;
		const isOwner = found.every((a) => a.tags.every((t) => t === F.GEN_SG || t === F.GEN_PL));
		if (!isOwner || j + 1 === to || !at.found[j + 1].some((a) => ix.rec(a.id).pos & (SUBST | ADJ | NUM | PRON | POSTP))) return true;
	}
	return false;
}

const inCases = (...cases: number[]) => (at: At) => {
	const [from, to] = at.clause();
	return at.found.slice(from, to).some((found, i) => from + i !== at.k && inForm(found, ...cases, ...cases.map((c) => c + CASES)));
};
const inPartitive = inCases(F.PAR_SG);
const inElative = inCases(F.ELA_SG);
const inAllative = inCases(F.ALL_SG);
const inIllative = inCases(F.ILL_SG);

/** RULES tell whether an idiom goes where a word stands, which it takes up to word end. */
const RULES: Record<string, (app: App, at: At, end: number, not?: string) => boolean> = {
	"+": (_app, _at, _end, not) => not === undefined,
	/** n is a noun or adjective next, s one in the same case, a an adjective or adverb, c a capital, i an infinitive later, o an object, p an owned thing. */
	n: (app, at, end) => at.gap(end) === " " && isNaming(app, at.found[end + 1]),
	s: (app, at, end) => RULES.n(app, at, end) && at.found[end + 1].some((a) => a.tags.some((t) => inForm(at.found[at.k], caseOf(t) || t))),
	a: ({ ix }, at, end) =>
		at.gap(end) === " " && (at.found[end + 1].some((a) => ix.rec(a.id).pos & (ADJ | ADV)) || /m(min|p[iaäoö]\p{L}*)$/u.test(norm(at.word(end + 1)))),
	i: (_app, at, end) => at.found.slice(end + 1, at.clause()[1]).some((found) => inForm(found, F.INF1, F.INF3_ILL)),
	o: hasObject,
	p: (_app, at, end) => at.found.slice(end + 1, Math.min(end + 5, at.clause()[1])).some((found) => found.some((a) => a.possessive)),
	c: (_app, at) => /^ [\p{Uppercase}\d]/u.test(at.text.slice(at.endOf(at.k))),
	tra: (_app, at) => inForm(at.found[at.k], F.TRA_SG, F.TRA_PL, F.ALL_SG),
	ela: (_app, at) => inElative(at),
	par: (_app, at) => inPartitive(at),
	all: (_app, at) => inAllative(at),
	ill: (_app, at) => inIllative(at),
	to: (_app, at) => {
		const [from, to] = at.clause();
		for (let j = from; j < to; j++) if (WHITHER.has(norm(at.word(j)))) return true;
		// What comes to someone, as in "minulle tuli jano", goes nowhere.
		return inIllative(at) || at.found.slice(at.k + 1, to).some((found) => inForm(found, F.ALL_SG, F.ALL_PL, F.INF3_ILL));
	},
	/** free is for an idiom that may have an object, though it has one of its own. */
	free: () => true,
};

/** isFit is true if the rules of an idiom hold. ":-o" is the opposite of ":o". */
function isFit(app: App, at: At, then: string[], not: string | undefined): boolean {
	const end = at.k + wordsOf(then).length;
	return then.filter(isRule).every((r) => {
		const isNot = r[1] === "-";
		return RULES[r.slice(isNot ? 2 : 1)](app, at, end, not) !== isNot;
	});
}

/** HELPING are verbs that mean something else with an infinitive, as in "saako tulla". */
const HELPING = new Set(["saada", "antaa", "pitää", "käydä", "tulla", "sopia", "jäädä", "oppia"]);

/** clashes is true if a verb has something with it that an idiom with another verb can't have. */
function clashes(app: App, at: At, { way, phrase, then }: Idiom, lemma: string): boolean {
	if (HELPING.has(lemma) && (way === "double" || !phrase.includes(lemma)) && RULES.i(app, at, at.k)) return true;
	if (way !== "verb" || phrase.length < 2 || phrase[0] === lemma || then.includes(":free")) return false;
	const end = at.k + wordsOf(then).length;
	const isTelling = /^\s*(että|ettei|miten|mitä|miksi|missä|kuka|onko|jos)(?!\p{Alphabetic})/u;
	return hasObject(app, at, end) || (phrase[0] !== "olla" && RULES.i(app, at, end)) || isTelling.test(at.text.slice(at.clauseEnd()).replace(/^,/, ""));
}

/** say puts an idiom in the form that word, a form of about, is in. */
function say(app: App, i: Idiom, word: string, about: string, a: Analysis, by: Said): string | undefined {
	if (i.like) {
		// A new word inflects as one that is known.
		const s = say(app, { ...i, phrase: [i.like], then: [], like: "" }, norm(word), about, a, by);
		let [like, own] = [i.like, i.phrase[0]];
		while (runes(like) > 1 && own && last(like) === last(own)) [like, own] = [strip(like, 1), strip(own, 1)];
		return s?.startsWith(like) ? matchCase(word, own + s.slice(like.length)) : undefined;
	}
	const [tag] = a.tags;
	if ((i.way === "verb" || i.way === "double") && isParticiple(formOf(tag)) && caseOf(tag)) return;
	const p = phrase(app, i, word, about, a, by);
	return p && matchCase(word, p.join(" "));
}

function phrase(app: App, { phrase, way }: Idiom, word: string, about: string, a: Analysis, by: Said): string[] | undefined {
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
			return verbPhrase(app, phrase, word, about, a, by);
		case "noun":
			return nounPhrase(app, phrase, a);
		case "fixed":
			return phrase;
	}
}

function verbPhrase(app: App, phrase: string[], word: string, about: string, a: Analysis, { not, person }: Said): string[] | undefined {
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
	// "Tulen tuntemaan luissani": what has no person is of the verb before.
	const own = owner(form, not) ?? (personOf(form) === undefined ? person : undefined);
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

/** isOrder is true if word k starts a sentence as a command. */
function isOrder(app: App, at: At, k: number): boolean {
	const found = at.found[k].filter((a) => a.tags.includes(F.IMP_2SG));
	if (!found.length || !isStart(at.gap(k - 1))) return false;
	return !inForm(found, F.PRES_3SG) || (hasObject(app, at, k) && !["voi", "saa"].includes(norm(at.word(k))));
}

function around(app: App, at: At): Context {
	const { ix } = app;
	const [from, to] = at.clause();
	const isVerbal = (t: number) => !caseOf(t) && (isFinite(t) || isPotential(t) || isCommand(t));
	const c: Context = { isFinite: false, isBeing: false, isBare: isOrder(app, at, at.k) };
	// What "ja" joins to the clause after the word may have a verb of its own.
	let end = at.k + 1;
	while (end < to && !JOINING.has(norm(at.word(end)))) end++;
	c.isFinite = at.found.slice(from, end).some((found, i) => {
		if (from + i === at.k) return false;
		if (found.some((a) => ix.rec(a.id).pos & NEG)) return true;
		// "Haluavat" is a participle only before a noun.
		if (inForm(found, F.PRES_3PL) && !inForm(at.found[from + i + 1] ?? [], F.NOM_PL)) return true;
		const deeds = found.filter((a) => a.tags.every(isVerbal));
		if (!deeds.length || deeds.some((a) => a.tags.some(isFinite))) return deeds.length > 0;
		// "Omista" could be a verb, but hardly ever is.
		const sense = meant(app, at.word(from + i), found);
		return !sense || sense[1].some((a) => a.tags.every(isVerbal));
	});
	if (at.k > from && JOINING.has(norm(at.word(at.k - 1)))) {
		// A joined verb is in the form of the one before it.
		c.isFinite = false;
		for (let j = at.k - 2; j >= from; j--) {
			const verbs = at.found[j].filter((a) => isVerb(ix.rec(a.id)));
			if (!verbs.length) continue;
			c.isFinite = verbs.every((a) => a.tags.every((t) => t === F.INF1));
			c.isBare = isOrder(app, at, j);
			break;
		}
	}
	for (let j = from; j < at.k; j++) {
		const w = norm(at.word(j));
		const deed = at.found[j].flatMap((a) => a.tags).find(isFinite) ?? 0;
		c.person = owner(deed, NEGATIONS.has(w) ? w : undefined) ?? (deed ? undefined : c.person);
		if (NEGATIONS.has(w)) [c.not, c.isBare] = [w, true];
		else if (c.not !== undefined && at.found[j].some((a) => a.tags.some(isVerbal))) c.isBare = false;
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
	const context = around(app, at);
	const found = resolve(app, at, context);
	if (!found) return;
	const [lemma, all] = found;
	const readings = all.map((a) => {
		const one = settle(a, context.isFinite);
		if (context.isBare && one.tags.includes(F.IMP_2SG)) one.tags = [F.IMP_2SG];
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

/** isTied is true if a verb belongs with a word that follows, as in "ottaa huomioon", or a form has a meaning of its own. */
function isTied(at: At, lemma: string): boolean {
	const words = WRONG.get(lemma);
	if (!words) return false;
	const [, to] = at.clause();
	for (let j = at.k; j < to; j++) if (words.has(norm(at.word(j)))) return true;
	return false;
}

/** add puts an option in a swap. One for more words of the text takes the place of the others. */
function add(at: At, swap: Swap, to: number, option: Option): void {
	if (at.isDouble(option.text, to)) return;
	if (to > swap.to) {
		swap.options = [];
		swap.to = to;
		swap.text = at.text.slice(swap.from, to);
	}
	if (swap.options.length < MOST_OPTIONS && !swap.options.some((o) => o.text === option.text)) swap.options.push(option);
}

function addFixed(app: App, l: Lexicon, at: At, not: string | undefined, isClean: boolean, swap: Swap): void {
	const word = at.word();
	const key = norm(word);
	const gap = at.gap(at.k - 1);
	const keys = [key];
	// "Ostoksilla" goes for "kaupassa", but not for "uudessa kaupassa".
	const isBound = isNaming(app, at.found[at.k]) && isDescribed(app, at, at.found[at.k].flatMap((a) => a.tags));
	if (gap === ", ") keys.push(`, ${key}`);
	if (isStart(gap)) keys.push(`^ ${key}`);
	for (const x of keys.flatMap((k) => l.fixed(k))) {
		const to = at.follows(x.then);
		if (to === undefined || to < swap.to || (isClean && x.isRude) || !isFit(app, at, x.then, not)) continue;
		if (isBound && !norm(x.instead).split(" ").includes(key)) continue;
		const s = matchCase(word, x.instead);
		add(at, swap, to, { text: at.text[to] === " " ? s : s.replace(/,+$/, ""), key: x.instead });
	}
}

function addIdioms(app: App, l: Lexicon, at: At, sense: Sense, isClean: boolean, swap: Swap): void {
	const word = at.word();
	const { not, isBeing } = sense.context;
	const { isAfterAdverb, isAdjective } = sense;
	for (const i of l.idioms(sense.lemma)) {
		const to = at.follows(i.then);
		if (to === undefined || to < swap.to || (isClean && i.isRude) || !isFit(app, at, i.then, not)) continue;
		const isSimile = i.phrase.includes("kuin") || i.phrase.includes("niin");
		if (isSimile && (not !== undefined || !closes(at.text.slice(to)))) continue;
		if (!isSimile && clashes(app, at, i, sense.lemma)) continue;
		if (i.way === "noun" && i.phrase.length > 1 && isAdjective && isAfterAdverb) continue;
		if (i.way === "simile" && (!isBeing || isAfterAdverb)) continue;
		for (const r of sense.readings) {
			const s = say(app, i, word, sense.lemma, r, sense.context);
			if (s === undefined) continue;
			const isLong = i.way === "double" && s.includes(" ");
			add(at, swap, to, { text: isLong ? matchCase(word, s.slice(s.lastIndexOf(" ") + 1)) : s, key: i.phrase.join(" ") });
			break;
		}
	}
}

/** isStart is true of what may come before a sentence. */
const isStart = (gap: string | undefined) => gap === undefined || /[.!?\n:"”]/.test(gap);

function swapOf(app: App, at: At, tone: Tone, known: number | undefined): Swap | undefined {
	const { ix } = app;
	const word = at.word();
	const key = norm(word);
	const gap = at.gap(at.k - 1);
	if (gap?.startsWith("-") || at.gap(at.k)?.startsWith("-")) return;
	if (isStart(gap) ? isNamed(key) : startsUpper(word) && /\p{Lowercase}/u.test(word)) return;
	if (at.k > 0 && isInstructive(at.found[at.k - 1], at.found[at.k])) return;
	const isMeasured = at.k > 0 && MEASURES.has(norm(at.word(at.k - 1)));
	const isAlone = isCounted(app, at.text.slice(at.to));
	const meaning = isAlone ? undefined : senseOf(app, at, known);
	const sense = meaning && !isTied(at, meaning.lemma) ? meaning : undefined;
	const { not } = around(app, at);
	const isDeed = sense !== undefined && isVerb(ix.rec(sense.readings[0].id));
	const swap: Swap = { from: at.from, to: at.to, text: word, lemma: sense?.lemma ?? key, options: [], own: 0, dark: 0, isDeed };
	const addAll = (lexicons: Lexicon[]) => {
		for (const l of lexicons) {
			if (!isMeasured) addFixed(app, l, at, not, tone.isClean, swap);
			if (sense) addIdioms(app, l, at, sense, tone.isClean, swap);
		}
		return swap.options.length;
	};
	swap.own = addAll(tone.own);
	swap.dark = Math.max(0, addAll(tone.dark ? [tone.dark] : []) - swap.own);
	addAll(tone.rest);
	const was = norm(swap.text);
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
