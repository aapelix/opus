/** Changes a sentence: "Hän tulee." to "Hän saattaa tulla." or "Tuleeko hän?". It gives up on what it is not sure of. */

import type { Index } from "./dict.ts";
import { ADJ, ADV, CONJ, F, NUM, POSTP, PRON, SUBST, caseOf, formOf, isCommand, isFinite, isPast, isPotential, isPresent, personOf, spell, tagOf } from "./morph.ts";
import { afterFirst, hasUpper, lowerFirst, norm, startsUpper, strip, unique, upperFirst, words } from "./text.ts";
import type { Words } from "./words.ts";

export type Kind = "doubt" | "sure" | "potential" | "question" | "present" | "past" | "conditional";

/** Edit is a kind of change and the ways to make it. */
export interface Edit {
	kind: Kind;
	texts: string[];
}

export const MAYBE = ["ehkä", "kai", "kenties", "luultavasti", "todennäköisesti", "varmaankin"];
const HEDGES = [...MAYBE, "ehkäpä", "mahdollisesti", "varmaan"];
export const MIGHT = ["saattaa", "taitaa"];
/** SURE are words that no doubt goes with. */
export const SURE = ["varmasti", "ilmeisesti", "tietenkin", "tietysti", "varmaan", "valitettavasti", "toivottavasti", "nähtävästi", "onneksi"];
/** TIED are words that an adverb after them belongs to. */
const TIED = ["totta", "hyvin", "erittäin", "melko", "varsin", "mitä", "tai", "ja", "ellei", "jos", "vaan"];
/** MODAL are verbs that "saattaa" does not go with. */
const MODAL = ["voida", "täytyä", ...MIGHT];
/** HELPERS are verbs that an infinitive follows. "Voit", "osaa" and "muisti" can be nouns too. */
const HELPERS = ["voida", "osata", "saada", "taitaa", "muistaa", "pelätä"];
const ORDERS = ["älä", "älkää", "älköön", "älkööt", "älkäämme"];
const PRONOUNS = ["minä", "sinä", "hän", "me", "te", "he"];
/** LANDS are also languages, which are written small, and LANGUAGE is what follows those. */
export const LANDS = ["suomi", "ruotsi", "venäjä", "viro", "saksa", "ranska", "englanti", "espanja", "italia", "norja", "tanska", "puola", "kiina", "japani", "turkki", "unkari", "kreikka", "latvia", "liettua", "islanti", "portugali", "hollanti"];
const LANGUAGE = /^(kiel|murte|sana|kirjakiel|puhekiel)/;
/** RARE is the weight of words that a name is more common than. */
const RARE = 5;
export const NOT = ["en", "et", "ei", "emme", "ette", "eivät"];
const HAS_NOT = /^(?:ett|jott|ell|mutt|vaikk|kosk)?(en|et|ei|emme|ette|eivät)(?:kä|kö|hän|pä|köhän|kään)?$/;
const JOINS = ["ja", "tai", "sekä", "vai", "eikä", "mutta"];
/** LEADS are first words that a new one goes after, and FIXED are those that let none near. */
const LEADS = ["ja", "mutta"];
const FIXED = ["sillä", "kyllä", "niin", "no", "siis", "joten", "eli", "vaan", "sekä", "tai", "siksi", "silti", "entä"];
/** ASKS and FORMS_ASK start a subordinate clause or a question. The latter do so in all their forms. */
const ASKS = ["miten", "miksi", "milloin", "kuinka", "minne", "jolloin", "jonne", "kuten"];
const FORMS_ASK = ["joka", "mikä", "kuka", "kumpi", "millainen"];
const SUBS = ["että", "jotta", "kun", "jos", "koska", "vaikka", "kunnes", "mikäli"];
const SUBS_NOT = /^(ett|jott|ell|vaikk|kosk)(en|et|ei|emme|ette|eivät)$/;
/** EVERY are words after which "joka" is "every", and ANY come after "mikä" in "mikä tahansa". */
const EVERY = ["päivä", "ilta", "aamu", "yö", "viikko", "kuukausi", "vuosi", "kesä", "talvi", "kerta", "paikka", "puoli", "ikinen", "toinen", "kolmas", "tapaus"];
const ANY = ["tahansa", "vain", "hyvänsä"];
/** WHEN start the clauses that are in the conditional if the main clause is. */
const WHEN = /^(kun|jos|mikäli|ell(en|et|ei|emme|ette|eivät))$/;
const LATER = ["huomenna", "ylihuomenna"];
const EARLIER = ["eilen", "toissapäivänä", "viime"];
const LIENEE = ["lienen", "lienet", "lienee", "lienemme", "lienette", "lienevät", "lienee"];
const PASSIVE = 6;
/** SMALL are the classes of words that are more common than the verbs that look like them. */
const SMALL = ADV | POSTP | PRON | CONJ;
const TO_PAST = F.PAST_1SG - F.PRES_1SG;
const TO_CONDITIONAL = F.COND_1SG - F.PRES_1SG;
const TO_POTENTIAL = F.POT_1SG - F.PRES_1SG;

/** GAP is what may be between words, and END after them. A quote would be a sentence in a sentence. */
const GAP = /^[\p{White_Space}\d.,:;%€+/–—-]*$/u;
const END = /^[\p{White_Space}\d.,:%€]*[!?…]*$/u;
const BREAK = /[,;:](?!\d)|\p{White_Space}[–—-]\p{White_Space}/u;

/** Reading is an entry and a form of it that a word can be. The tag tells a participle's case too. */
interface Reading {
	id: number;
	f: number;
	tag: number;
	clitic: string;
}

/** Word is a word of a sentence and the gap before it. */
export interface Word {
	i: number;
	gap: string;
	text: string;
	readings: Reading[];
}

/** Verb is a finite verb. With a word such as "ei", which is then its not, it is the word that tells what is not done. */
export interface Verb {
	word: Word;
	not?: Word;
	id: number;
	f: number;
	clitic: string;
}

interface Clause {
	words: Word[];
	/** sub is the word that a subordinate clause starts with. */
	sub?: string;
	/** verbs are missing if it is not sure which they are. */
	verbs?: Verb[];
}

/** Change is what takes the place of some of the words: one of the texts. */
type Change = Map<Word, string[]>;

const GONE: string[] = [];

const isOne = (w: Word | undefined, any: string[]) => !!w && any.includes(norm(w.text));
const is = (w: Word, f: number) => w.readings.some((r) => r.f === f && !r.clitic);
const isTold = (r: Reading) => isFinite(r.f) || isPotential(r.f);
const isDone = (w?: Word) => !!w && (is(w, F.PCP_PAST_ACT) || is(w, F.PCP_PAST_PASS));

/** finite gives the one finite form that a word can be. "Voi" is both the present and the past, and is taken for the present. */
function finite(w: Word): Reading | undefined {
	const [own, ...rest] = w.readings.filter(isTold);
	return own && rest.every((r) => r.id === own.id && (r.f === own.f || r.f === own.f + TO_PAST)) ? own : undefined;
}

/** negated gives the verb that a word such as "ei" belongs with. */
function negated(not: Word, all: Word[]): Verb | undefined {
	const at = all.indexOf(not) + 1;
	const person = NOT.indexOf(norm(not.text).match(HAS_NOT)![1]);
	const done = person < 3 ? F.PCP_PAST_ACT : tagOf(F.PCP_PAST_ACT, F.NOM_PL);
	if (all.some((w) => isOne(w, ["liene"]))) return;
	for (const word of all.slice(at, at + 3)) {
		const own = word.readings.filter((r) => !r.clitic && (r.f === F.IMP_2SG || r.tag === done));
		if (!own.length) continue;
		const [{ id, f }] = own;
		if (own.some((r) => r.id !== id || r.f !== f)) return;
		return { word, not, id, f: (f === F.IMP_2SG ? F.PRES_1SG : F.PAST_1SG) + person, clitic: "" };
	}
}

/** Finder finds the finite verbs of a clause. */
class Finder {
	private ix: Index;
	private all: Word[];
	private names?: Words;
	private verbs: Verb[] = [];

	constructor(ix: Index, all: Word[], names?: Words) {
		this.ix = ix;
		this.all = all;
		this.names = names;
	}

	/** find gives nothing if it is not sure of the verbs, so that no sentence is changed by half. */
	find(): Verb[] | undefined {
		const isOrder = (w: Word) => w.readings.length > 0 && w.readings.every((r) => isCommand(r.f));
		for (const not of this.all.filter((w) => HAS_NOT.test(norm(w.text)))) {
			const verb = negated(not, this.all);
			if (!verb) return;
			this.verbs.push(verb);
		}
		if (this.all.some((w) => isOne(w, ORDERS) || (isOrder(w) && !this.isTaken(w)))) return;
		const parts: Word[][] = [[]];
		for (const w of this.all) {
			if (isOne(w, JOINS)) parts.push([]);
			parts[parts.length - 1].push(w);
		}
		for (const part of parts) {
			const found = this.inPart(part);
			if (!found) return;
			for (const word of found) this.verbs.push({ word, ...finite(word)! });
		}
		return this.verbs.sort((a, b) => a.word.i - b.word.i);
	}

	private isTaken(w: Word): boolean {
		return this.verbs.some((v) => v.word === w || v.not === w);
	}

	/** isVerb guesses if a word such as "tuli" or "pieni" is a verb and no noun, or gives nothing if it can well be either. */
	private isVerb(w: Word): boolean | undefined {
		const { names } = this;
		const nouns = w.readings.filter((r) => !isTold(r) && r.f !== F.INF1 && !isCommand(r.f));
		if (!names || !nouns.length) return true;
		const most = (all: Reading[]) => Math.max(1, ...all.map((r) => names.weight(r.id)));
		const odds = most(w.readings.filter(isTold)) / most(nouns);
		const isAdjective = nouns.some((r) => this.ix.rec(r.id).pos & ADJ);
		return odds >= 0.5 ? true : odds < 0.25 || isAdjective ? false : undefined;
	}

	/** isSure is true of a word that can only be a finite verb. */
	private isSure(w: Word): boolean {
		// "Pienin" is the smallest one, which the dictionary has only as a form of other words.
		const isVerbal = (r: Reading) => isTold(r) || isCommand(r.f) || (r.tag === F.INS_PL && !(this.ix.rec(r.id).pos & ADJ));
		const own = finite(w);
		const isHelper = own && HELPERS.includes(this.ix.rec(own.id).lemma) && this.all.slice(this.all.indexOf(w) + 1).some((x) => is(x, F.INF1));
		return !!own && (isHelper || w.readings.every(isVerbal));
	}

	/** inPart finds the verbs between two words such as "ja". */
	private inPart(part: Word[]): Word[] | undefined {
		const left = part.filter((w) => !this.isTaken(w));
		const sure = left.filter((w) => this.isSure(w));
		const others = left.filter((w) => w.readings.some(isTold) && !sure.includes(w) && this.isVerb(w) !== false);
		const isInfinitive = (w: Word) => is(w, F.INF1);
		// "Asuvat" is also a participle, which a noun follows.
		const isParticiple = (w: Word) => is(w, F.PRES_3PL) && is(w, F.PCP_PRES_ACT);
		const infinitives = others.filter(isInfinitive);
		const [first] = [...sure, ...part.filter((w) => this.isTaken(w))].sort((a, b) => a.i - b.i);
		if (first) {
			// "Kylvimme" is of two verbs, and "pyytää" before a verb is not its infinitive.
			const isOdd = (w: Word) => (isInfinitive(w) ? w.i < first.i : w.readings.every(isTold));
			return others.some(isOdd) ? undefined : sure;
		}
		if (!others.length) return [];
		const isEarlier = this.verbs.length > 0 && this.verbs.some((v) => v.word.i < part[0].i);
		const plural = others.find((w) => isParticiple(w) && !(this.all[this.all.indexOf(w) + 1] && is(this.all[this.all.indexOf(w) + 1], F.NOM_PL)));
		if (plural && finite(plural) && others.every((w) => w === plural || (isInfinitive(w) && w.i > plural.i))) return [plural];
		if (infinitives.length) {
			const [verb] = infinitives;
			// The latter of "istuu ja auttaa" is a verb, but that of "on kaunis ja helppo auttaa" is not.
			const isNext = verb === part[1] && !this.all.some((w) => w.i < part[0].i && isInfinitive(w) && !this.isTaken(w));
			const isKnown = part.every((w) => w.i > verb.i || w.readings.length || startsUpper(w.text) || this.ix.isCompound(w.text));
			// In "keksi soveltaa" the first may be the verb.
			const isLed = others.some((w) => !isInfinitive(w) && w.i === verb.i - 1);
			return (isEarlier ? isNext : isKnown) && !isLed && this.isVerb(verb) && finite(verb) ? [verb] : undefined;
		}
		// "Takaisin" is hardly ever a form of "taata".
		const isSmall = (w: Word) => w.readings.some((r) => this.ix.rec(r.id).pos & SMALL);
		const [verb, ...rest] = others.filter((w) => !isSmall(w));
		if (!verb) return others.every((w) => isOne(w, ["eli"]) && !isOne(this.all[this.all.indexOf(w) - 1], PRONOUNS)) ? [] : undefined;
		const own = finite(verb);
		// "Kun kutsut" has no other word that could be its verb.
		const isLikely = this.isVerb(verb) ?? isOne(this.all[0], SUBS);
		if (rest.length || !own || !isLikely || (isParticiple(verb) && part.length < this.all.length)) return;
		// "Tulostin" after "ja" is a thing, unless "minä" did something before.
		const isOfUs = ![2, 5, PASSIVE].includes(personOf(own.f)!);
		return isEarlier && isOfUs && !this.verbs.some((v) => personOf(v.f) === personOf(own.f)) ? undefined : [verb];
	}
}

/** clausesOf cuts the words at each comma and such. */
function clausesOf(all: Word[]): Word[][] {
	const out: Word[][] = [];
	for (const w of all) {
		if (!w.i || BREAK.test(w.gap)) out.push([]);
		out[out.length - 1].push(w);
	}
	return out;
}

/** Sentence is a sentence taken apart. */
export class Sentence {
	readonly words: Word[];
	readonly clauses: Clause[];
	/** main has the words that are in no subordinate clause. */
	readonly main: Word[];
	/** verb is that of the main clause, if it has just one. */
	readonly verb?: Verb;
	readonly tail: string;
	private ix: Index;
	private isUpper: boolean;
	/** isFree is true if the first word can go elsewhere, as it is known whether it is a name. */
	private isFree = false;

	private constructor(ix: Index, text: string, names?: Words) {
		this.ix = ix;
		const spans = words(text);
		const ends = [0, ...spans.map((s) => s[1])];
		this.words = spans.map(([from, to], i) => this.word(i, text.slice(ends[i], from), text.slice(from, to), text.slice(to).trimStart(), names));
		this.tail = text.slice(ends[spans.length]);
		this.isUpper = spans.length > 0 && startsUpper(text.slice(...spans[0]));
		this.clauses = clausesOf(this.words).map((all, i) => {
			const isAsked = !i && this.tail.includes("?") && !isOne(all[0], SUBS);
			return { words: all, sub: isAsked ? undefined : this.sub(all), verbs: new Finder(ix, all, names).find() };
		});
		const main = this.clauses.filter((c) => c.sub === undefined);
		this.main = main.flatMap((c) => c.words);
		// "Hän sanoi että tulee" lacks a comma.
		const isWhole = main.every((c) => c.verbs) && !this.main.some((w) => this.isSub(w));
		const verbs = main.flatMap((c) => c.verbs ?? []);
		if (isWhole && verbs.length === 1) this.verb = verbs[0];
	}

	/** read takes a sentence apart, if it is plain enough. With names it knows better which words are names. */
	static read(ix: Index, text: string, names?: Words): Sentence | undefined {
		const s = new Sentence(ix, text, names);
		return s.words.length && s.words.every((w) => GAP.test(w.gap)) && END.test(s.tail) ? s : undefined;
	}

	private word(i: number, gap: string, text: string, rest: string, names?: Words): Word {
		const known = this.ix.analyse(text);
		const isNamed = (id: number) => {
			const lemma = this.lemma(id);
			return startsUpper(lemma) || (!!names && (LANDS.includes(lemma) ? !LANGUAGE.test(rest) : names.isName(lemma)));
		};
		const isName = startsUpper(text) && (i > 0 || names?.isName(norm(text)) || (known.length > 0 && known.every((a) => isNamed(a.id))));
		// A rare word at the start of a sentence can be a name that is missing from the names.
		const isCommon = known.some((a) => !isNamed(a.id) && (!names || names.weight(a.id) >= RARE));
		if (!i) this.isFree = !gap && (isName || isCommon || !startsUpper(text));
		return {
			i,
			gap,
			text: !i && isCommon && !isName && !hasUpper(afterFirst(text)) ? lowerFirst(text) : text,
			readings: isName ? [] : known.flatMap(({ id, tags, clitic }) => tags.map((tag) => ({ id, f: formOf(tag), tag, clitic }))),
		};
	}

	private isSub(w: Word): boolean {
		const key = norm(w.text);
		const next = this.words[w.i + 1];
		// "Minä" is also a form of "mikä".
		if (key === "minä" || isOne(next, ANY) || (key === "joka" && next?.readings.some((r) => EVERY.includes(this.lemma(r.id))))) return false;
		return SUBS.includes(key) || ASKS.includes(key) || SUBS_NOT.test(key) || w.readings.some((r) => !r.clitic && FORMS_ASK.includes(this.lemma(r.id)));
	}

	/** sub finds what a subordinate clause starts with: "jonka", "ja että", "ennen kuin". */
	private sub(all: Word[]): string | undefined {
		const [first, second] = isOne(all[0], JOINS) ? all.slice(1) : all;
		if (isOne(second, ["kuin"]) && isOne(first, ["ennen", "niin", "aivan", "ikään"])) return "kuin";
		return first && (this.isSub(first) || isOne(first, ["kuin"])) ? norm(first.text) : undefined;
	}

	lemma(id: number): string {
		return this.ix.rec(id).lemma;
	}

	pos(id: number): number {
		return this.ix.rec(id).pos;
	}

	texts(id: number, f: number): string[] {
		return unique(this.ix.allForms(id).of(f));
	}

	/** done gives the participles that follow "lienee" or "ei". */
	done(id: number, person: number): string[] {
		if (person === PASSIVE) return this.texts(id, F.PCP_PAST_PASS);
		const all = this.texts(id, F.PCP_PAST_ACT);
		return person < 3 ? all : all.map((s) => `${strip(s, 2)}eet`);
	}

	/** with adds a clitic to a form of a verb. */
	with(id: number, f: number, form: string, clitic: string): string {
		return spell(this.ix.allForms(id), f, form, { possessive: "", clitic })!;
	}

	/** might gives the forms of "saattaa" or "taitaa". */
	might(lemma: string, f: number): string[] {
		return this.ix.byLemma(lemma).flatMap((id) => this.texts(id, f));
	}

	/** isTurned is true of "tuli hän", in which nothing can come right after the verb. */
	isTurned({ word, not }: Verb): boolean {
		return isOne(this.words[word.i + 1], PRONOUNS) || (!!not && isOne(this.words[not.i + 1], PRONOUNS));
	}

	isCompound(w: Word): boolean {
		return this.ix.isCompound(w.text);
	}

	has(any: string[]): boolean {
		return this.main.some((w) => isOne(w, any));
	}

	/** first is the word that a new first word goes before. */
	first(): Word | undefined {
		const [first, second] = this.main;
		if (this.clauses[0].sub !== undefined || isOne(first, FIXED)) return;
		if (isOne(first, LEADS)) return second?.gap === " " ? second : undefined;
		return this.isFree ? first : undefined;
	}

	/** put gives the sentence with a change, in each way that it can be made. */
	put(change: Change, tail = this.tail): string[] {
		let out = [""];
		let gap: string | undefined;
		for (const w of this.words) {
			// Of the gaps around a word that is gone, the one with a comma stays.
			if (gap === undefined) gap = w.gap;
			else if (!gap.trim() && out[0]) gap = w.gap;
			const said = change.get(w) ?? [w.text];
			if (said === GONE) continue;
			out = out.flatMap((o) => said.map((s) => o + gap + s));
			gap = undefined;
		}
		return out.map((s) => (this.isUpper ? upperFirst(s) : s) + tail);
	}
}

/** agrees is false when many do something but the verb is in the singular. */
function agrees({ main }: Sentence, { word, f }: Verb): boolean {
	const isMany = (w: Word) => is(w, F.NOM_PL) || w.text === "ja";
	return !(f === F.PRES_3SG || f === F.PAST_3SG) || !main.slice(0, main.indexOf(word)).some(isMany);
}

/** isSubject is false of adverbs, which have no other form. */
const isSubject = (s: Sentence, w: Word) => w.readings.some(({ id, f }) => f === F.NOM_SG && s.texts(id, F.GEN_SG).length);

/** mightOf takes "saattaa tulla" apart: it gives the infinitive and its entry. */
export function mightOf(s: Sentence): [Word, number] | undefined {
	const { verb, main } = s;
	if (!verb || verb.not || verb.clitic || !MIGHT.includes(s.lemma(verb.id)) || !(isPresent(verb.f) || isPast(verb.f))) return;
	if (!agrees(s, verb) || s.has(MAYBE)) return;
	const i = main.indexOf(verb.word);
	const j = main.findIndex((w, k) => k > i && k < i + 4 && is(w, F.INF1));
	if (j < 0) return;
	const infinitive = main[j];
	const { id } = infinitive.readings.find((r) => r.f === F.INF1)!;
	if (infinitive.readings.some((r) => r.id !== id || (r.f !== F.INF1 && r.f !== F.PRES_3SG))) return;
	// "Saattaa istua ja lukea" has two verbs to change.
	if (main.slice(j).some((w) => isOne(w, ["ja", "tai", "sekä", "vai"])) && main.slice(j + 1).some((w) => is(w, F.INF1))) return;
	// "Sen saattaa rikkoa" is what anyone can do, and it has no potential.
	const isAnyone = (verb.f === F.PRES_3SG || verb.f === F.PAST_3SG) && s.lemma(id) !== "olla";
	return isAnyone && !main.some((w) => w !== verb.word && w !== infinitive && isSubject(s, w)) ? undefined : [infinitive, id];
}

/** potential puts the main clause in the potential mood, without a word such as "ehkä" or "saattaa". */
export function potential(s: Sentence): Change | undefined {
	const { verb, main } = s;
	if (!verb || verb.clitic || !(isPresent(verb.f) || isPast(verb.f))) return;
	const { word, not, id, f } = verb;
	const person = personOf(f)!;
	const might = mightOf(s);
	if (might) {
		const [infinitive, id] = might;
		if (!isPast(f)) return new Map([[word, s.texts(id, f + TO_POTENTIAL)], [infinitive, GONE]]);
		return isDone(main[main.indexOf(infinitive) + 1]) ? undefined : new Map([[word, [LIENEE[person]]], [infinitive, s.done(id, person)]]);
	}
	if (MIGHT.includes(s.lemma(id)) || s.isTurned(verb)) return;
	const hedges = main.filter((w) => isOne(w, MAYBE));
	const [i, k] = [main.indexOf(hedges[0]), main.indexOf(word)];
	const isNear = (w: Word) => i <= 0 || Math.abs(i - main.indexOf(w)) === 1;
	if (hedges.length > 1 || isOne(main[i - 1], TIED) || !(isNear(word) || (not && isNear(not)))) return;
	const change: Change = new Map(hedges.map((w) => [w, GONE]));
	const isOfPast = isPast(f) && isDone(main[k + 1]);
	if (not) {
		if (!isOne(not, NOT) || isOfPast) return;
		return change.set(word, isPast(f) ? [`liene ${word.text}`] : s.texts(id, F.POT_1SG).map((t) => strip(t, 1)));
	}
	if (!agrees(s, verb) || (isPast(f) && s.lemma(id) === "olla" && main.some(isDone))) return;
	return change.set(word, isPast(f) ? s.done(id, person).map((p) => `${LIENEE[person]} ${p}`) : s.texts(id, f + TO_POTENTIAL));
}

/** doubt adds a word such as "ehkä" or "saattaa". */
function doubt(s: Sentence): Change[] {
	const { verb, main } = s;
	if (!verb || verb.clitic || !(isPresent(verb.f) || isPast(verb.f)) || s.has([...HEDGES, ...SURE]) || MIGHT.includes(s.lemma(verb.id)) || s.isTurned(verb)) return [];
	const { word, not, id, f } = verb;
	const [infinitive] = s.texts(id, F.INF1);
	const isModal = MODAL.includes(s.lemma(id));
	const swap = (text: string): Change => new Map([[word, [text]]]);
	if (not) {
		if (!isOne(not, NOT)) return [];
		const out = ["ehkä", "välttämättä"].map((w) => swap(`${w} ${word.text}`));
		const [none] = s.might("taitaa", F.IMP_2SG);
		const [past] = s.might("taitaa", F.PCP_PAST_ACT);
		const said = !isPast(f) ? none : past && (personOf(f)! < 3 ? past : `${strip(past, 2)}eet`);
		return isModal || !said ? out : [...out, swap(`${said} ${infinitive}`)];
	}
	const next = main[main.indexOf(word) + 1];
	const isLast = !next || BREAK.test(next.gap) || next.i !== word.i + 1;
	const out: Change[] = [];
	// "On tehtävä" is what must be done.
	if (!isModal && !(next && s.lemma(id) === "olla" && is(next, F.PCP_PRES_PASS)))
		for (const m of MIGHT) out.push(...s.might(m, f).slice(0, 1).map((said) => swap(`${said} ${infinitive}`)));
	const first = s.first();
	if (word !== main[0] || !isLast) for (const w of ["ehkä", "luultavasti", "kai"]) out.push(swap(isLast ? `${w} ${word.text}` : `${word.text} ${w}`));
	if (first) out.push(new Map([[first, [`ehkä ${first.text}`]]]));
	return out;
}

/** sure takes the doubt away. */
function sure(s: Sentence): Change | undefined {
	const isHedge = (w: Word) => HEDGES.includes(w.text) && !(w.i === 0 && w.text === "kai");
	const hedges = s.words.filter(isHedge);
	if (hedges.length) {
		const [hedge] = hedges;
		const all = s.clauses.find((c) => c.words.includes(hedge))!.words;
		const isAlone = all.length === 1 || isOne(s.words[hedge.i - 1], TIED);
		return hedges.length > 1 || isAlone ? undefined : new Map([[hedge, GONE]]);
	}
	const might = mightOf(s);
	if (might) return new Map([[s.verb!.word, s.texts(might[1], s.verb!.f)], [might[0], GONE]]);
	if (!s.verb || !isPotential(s.verb.f)) return;
	const { word, id, f, clitic } = s.verb;
	const now = f - TO_POTENTIAL;
	return new Map([[word, s.texts(id, now).map((t) => s.with(id, now, t, clitic))]]);
}

/** isOfSubject is true of a word that can be a part of the subject. */
function isOfSubject(s: Sentence, w: Word): boolean {
	const CASES = [F.NOM_SG, F.NOM_PL, F.GEN_SG, F.GEN_PL, F.PAR_SG, F.PAR_PL];
	const isFit = ({ id, tag }: Reading) => {
		const pos = s.pos(id);
		return CASES.includes(caseOf(tag) || tag) && !(pos & (ADV | POSTP) && !(pos & (SUBST | ADJ | PRON | NUM)));
	};
	if (!w.readings.length) return startsUpper(w.text) || s.isCompound(w);
	return isOne(w, ["ja", "tai", "sekä", "eli"]) || w.readings.some(isFit);
}

/** question asks whether it is so. */
function question(s: Sentence): Change | undefined {
	const { verb, main } = s;
	const first = s.first();
	if (!verb || verb.clitic || isPotential(verb.f) || s.isTurned(verb) || !first || s.has([...HEDGES, ...SURE])) return;
	const { not, id, f } = verb;
	if (not && !isOne(not, NOT)) return;
	const word = not ?? verb.word;
	const asked = not ? `${norm(not.text)}kö` : s.with(id, f, verb.word.text, "ko");
	if (word === first) return new Map([[word, [asked]]]);
	// "Eilen illalla hän tuli" would need another order.
	const before = main.slice(main.indexOf(first), main.indexOf(word));
	if (before.length > 1 && !before.every((w) => isOfSubject(s, w))) return;
	return new Map([[first, [`${asked} ${first.text}`]], [word, GONE]]);
}

/** recast puts verbs in another tense or mood, which is so many forms away. */
function recast(s: Sentence, verbs: Verb[], by: number): Change | undefined {
	const change: Change = new Map();
	for (const { word, not, id, f, clitic } of verbs) {
		const now = f + by;
		const forms = !not ? s.texts(id, now) : isPast(now) ? s.done(id, personOf(now)!) : s.texts(id, isPresent(now) ? F.IMP_2SG : F.COND_3SG);
		if (!forms.length) return;
		change.set(word, [not ? forms[0] : s.with(id, now, forms[0], clitic)]);
	}
	return change.size ? change : undefined;
}

/** tense changes the tense of the whole sentence. */
function tense(s: Sentence, isNow: (f: number) => boolean, by: number, unfit: string[]): Change | undefined {
	if (s.words.some((w) => isOne(w, unfit)) || s.clauses.some((c) => !c.verbs)) return;
	const verbs = s.clauses.flatMap((c) => c.verbs!);
	const isMain = (v: Verb) => s.main.includes(v.word);
	if (verbs.some((v) => !isPresent(v.f) && !isPast(v.f)) || !verbs.some((v) => isMain(v) && isNow(v.f))) return;
	return recast(s, verbs.filter((v) => isNow(v.f)), by);
}

function conditional(s: Sentence): Change | undefined {
	const clauses = s.clauses.filter((c) => c.sub === undefined || WHEN.test(c.sub));
	const verbs = clauses.flatMap((c) => c.verbs ?? []);
	const isRight = clauses.every((c) => c.verbs) && verbs.every((v) => isPresent(v.f)) && verbs.some((v) => s.main.includes(v.word));
	return isRight ? recast(s, verbs, TO_CONDITIONAL) : undefined;
}

/** edits gives the changes that suit a sentence. */
export function edits(ix: Index, names: Words, text: string): Edit[] {
	const s = Sentence.read(ix, text, names);
	if (!s) return [];
	const isTold = !/[!?]/.test(s.tail);
	const made = (kind: Kind, changes: (Change | undefined)[], tail?: string): Edit => ({
		kind,
		texts: unique(changes.flatMap((c) => (c ? s.put(c, tail) : []))).filter((t) => t !== text),
	});
	return [
		made("doubt", isTold ? doubt(s) : []),
		made("sure", [sure(s)]),
		made("potential", [isTold && !s.has(SURE) ? potential(s) : undefined]),
		made("question", [isTold ? question(s) : undefined], `${s.tail.replace(/\.*$/, "")}?`),
		made("present", [tense(s, isPast, -TO_PAST, EARLIER)]),
		made("past", [tense(s, isPresent, TO_PAST, LATER)]),
		made("conditional", [conditional(s)]),
	].filter((e) => e.texts.length);
}
