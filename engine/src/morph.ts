/** Inflects words. */

import harmonyOwn from "../text/harmony-own.txt" with { type: "text" };
import harmonyKotus from "../text/harmony.txt" with { type: "text" };
import nounRows from "../text/nouns.txt" with { type: "text" };
import pronounRows from "../text/pronouns.txt" with { type: "text" };
import verbRows from "../text/verbs.txt" with { type: "text" };
import { before, isAlphabetic, last, lower, lowerAll, startsUpper, strip, unique } from "./text.ts";

// The order matters: see what follows.
const FORMS = [
	"NONE", "NOM_SG", "GEN_SG", "PAR_SG", "ESS_SG", "TRA_SG", "INE_SG", "ELA_SG", "ILL_SG", "ADE_SG", "ABL_SG", "ALL_SG", "ABE_SG",
	"NOM_PL", "GEN_PL", "PAR_PL", "ESS_PL", "TRA_PL", "INE_PL", "ELA_PL", "ILL_PL", "ADE_PL", "ABL_PL", "ALL_PL", "ABE_PL", "INS_PL",
	"ACC_PL", "ACC_SG", "STEM", "PRES_1SG", "PRES_2SG", "PRES_3SG", "PRES_1PL", "PRES_2PL", "PRES_3PL", "PRES_PASS", "PAST_1SG",
	"PAST_2SG", "PAST_3SG", "PAST_1PL", "PAST_2PL", "PAST_3PL", "PAST_PASS", "COND_1SG", "COND_2SG", "COND_3SG", "COND_1PL",
	"COND_2PL", "COND_3PL", "COND_PASS", "POT_1SG", "POT_2SG", "POT_3SG", "POT_1PL", "POT_2PL", "POT_3PL", "POT_PASS", "IMP_2SG",
	"IMP_3SG", "IMP_1PL", "IMP_2PL", "IMP_3PL", "IMP_PASS", "INF1", "INF2_INE", "INF2_INS", "INF2_PASS", "INF3_INE", "INF3_ELA",
	"INF3_ILL", "INF3_ADE", "INF3_ABE", "INF3_INS", "INF4", "PCP_PRES_ACT", "PCP_PRES_PASS", "PCP_PAST_ACT", "PCP_PAST_PASS",
	"PCP_AGENT", "PCP_NEG",
] as const;

/** F has the number of each inflected form. */
export const F = Object.fromEntries(FORMS.map((name, i) => [name, i])) as Record<(typeof FORMS)[number], number>;

/** nameOf gives the name of a form, such as "ine.sg". */
export const nameOf = (f: number) => (f ? FORMS[f].toLowerCase().replaceAll("_", ".") : "");
const NAMED = new Map(FORMS.map((_, i) => [nameOf(i), i]));
/** named finds the form with a name. */
export const named = (name: string) => NAMED.get(name);

/** CASES is how many cases a noun has in the singular, before those of the plural. */
export const CASES = 12;

/** A tag is a form, and for a participle also the case it is in, over so many bits. */
const CASE_BITS = 7;
export const tagOf = (form: number, inCase: number) => form | (inCase << CASE_BITS);
export const formOf = (tag: number) => tag & ((1 << CASE_BITS) - 1);
export const caseOf = (tag: number) => tag >> CASE_BITS;

const between = (from: keyof typeof F, to: keyof typeof F) => {
	const [a, b] = [F[from], F[to]];
	return (f: number) => f >= a && f <= b;
};
const isPlural = between("NOM_PL", "ACC_PL");
/** isFinite is true in the present, past and conditional. */
export const isFinite = between("PRES_1SG", "COND_PASS");
export const isPresent = between("PRES_1SG", "PRES_PASS");
export const isPast = between("PAST_1SG", "PAST_PASS");
export const isPotential = between("POT_1SG", "POT_PASS");
export const isCommand = between("IMP_2SG", "IMP_PASS");
export const isParticiple = between("PCP_PRES_ACT", "PCP_NEG");
const isPersonal = between("PRES_1SG", "POT_PASS");
const isInfinitive = between("INF1", "INF2_PASS");

/** personOf is the place of a verb form in its row: 0 for "minä" to 5 for "he" and 6 for the passive. */
export function personOf(f: number): number | undefined {
	return isPersonal(f) ? (f - F.PRES_1SG) % 7 : undefined;
}

/** The classes of words, as bits. */
export const SUBST = 1;
export const ADJ = 1 << 1;
export const VERB = 1 << 2;
export const ADV = 1 << 3;
export const INTERJ = 1 << 4;
export const PRON = 1 << 5;
export const NUM = 1 << 6;
export const CONJ = 1 << 7;
export const PREP = 1 << 8;
export const POSTP = 1 << 9;
export const ABBR = 1 << 10;
export const NEG = 1 << 11;

export const GRADE_MAY_STAY = 2;
export const PLURAL_ONLY = 4;

/** Spec is an inflection type of Kotus: its number, the letter of its consonant gradation and flags. */
export interface Spec {
	tn: number;
	av: string;
	flags: number;
}

export function spec(tn = 0, av = "", flags = 0): Spec {
	return { tn, av, flags };
}

/** Entry is a word and how it inflects: from cut on by specs, and before it by front. */
export interface Entry {
	lemma: string;
	cut: number;
	specs: Spec[];
	front: Spec;
}

export function isVerb(e: Entry): boolean {
	return e.specs.some((s) => s.tn >= 52 && s.tn <= 78);
}

/** Forms are the forms of a word, each a tag and a text. */
export class Forms {
	tags: number[] = [];
	texts: string[] = [];
	/** front is the start of a compound that does not inflect. */
	private front: string;

	constructor(front = "") {
		this.front = front;
	}

	get length(): number {
		return this.tags.length;
	}

	/** of gives the texts of a form. */
	of(tag: number): string[] {
		return this.texts.filter((_, i) => this.tags[i] === tag);
	}

	first(tag: number): string | undefined {
		return this.texts[this.tags.indexOf(tag)];
	}

	/** all gives the texts but those of stems, which are no words. */
	all(): string[] {
		return this.texts.filter((_, i) => formOf(this.tags[i]) !== F.STEM && caseOf(this.tags[i]) !== F.STEM);
	}

	add(tag: number, text: string): void {
		this.tags.push(tag);
		this.texts.push(this.front + text);
	}

	set(i: number, text: string): void {
		this.texts[i] = this.front + text;
	}

	private bare(i: number): string {
		return this.texts[i].slice(this.front.length);
	}

	/** starting gives the place and rest of each form after from that starts with a text. */
	private starting(from: number, start: string): [number, string][] {
		const out: [number, string][] = [];
		for (let i = from; i < this.length; i++) {
			const text = this.bare(i);
			if (text.startsWith(start)) out.push([i, text.slice(start.length)]);
		}
		return out;
	}

	/** swapStart changes how each form after from starts, if it starts with old. */
	swapStart(from: number, old: string, now: string): void {
		for (const [i, rest] of this.starting(from, old)) this.set(i, now + rest);
	}

	/** vary adds to each form after from that starts with old one that starts with now. */
	vary(from: number, old: string, now: string): void {
		for (const [i, rest] of this.starting(from, old)) this.add(this.tags[i], now + rest);
	}

	/** lengthen puts a longer start in place of the first n letters of a form. */
	lengthen(i: number, n: number, start: string): void {
		const text = this.bare(i);
		if (text.startsWith(start.slice(0, n))) this.set(i, start + text.slice(n));
	}

	/** lead puts one of the texts of a form after from before the others. */
	lead(from: number, tag: number, text: string): void {
		const first = this.tags.indexOf(tag, from);
		if (first < 0) return;
		for (let i = first + 1; i < this.length; i++) {
			if (this.tags[i] !== tag || this.bare(i) !== text) continue;
			this.tags.splice(first, 0, ...this.tags.splice(i, 1));
			this.texts.splice(first, 0, ...this.texts.splice(i, 1));
			return;
		}
	}

	/** keep takes out the forms after from that f is not true of. */
	keep(from: number, f: (tag: number, i: number) => boolean): void {
		const kept = this.tags.map((tag, i) => i < from || f(tag, i));
		this.tags = this.tags.filter((_, i) => kept[i]);
		this.texts = this.texts.filter((_, i) => kept[i]);
	}

	/** dedup takes out each form after from that is there twice. */
	dedup(from: number): void {
		const seen = new Set<string>();
		this.keep(from, (tag, i) => seen.size < seen.add(`${tag} ${this.texts[i]}`).size);
	}
}

const GRADATION: Record<string, [string, string][]> = {
	A: [["kk", "k"]],
	B: [["pp", "p"]],
	C: [["tt", "t"]],
	D: [["k", ""]],
	E: [["p", "v"]],
	F: [["t", "d"]],
	G: [["nk", "ng"]],
	H: [["mp", "mm"]],
	I: [["lt", "ll"]],
	J: [["nt", "nn"]],
	K: [["rt", "rr"]],
	L: [["lk", "lj"], ["rk", "rj"], ["hk", "hj"]],
	M: [["uk", "uv"], ["yk", "yv"]],
};

/** lastOf finds the last place of part in word. A lone letter does not match half of a double one. */
function lastOf(word: string, part: string): number {
	let i = word.lastIndexOf(part);
	if (part.length === 1) while (i >= 0 && (word[i - 1] === part || word[i + 1] === part)) i = i ? word.lastIndexOf(part, i - 1) : -1;
	return i;
}

/** replaceLast swaps the last of the pairs found in word. */
function replaceLast(word: string, av: string, isStrong: boolean): string {
	let [at, out] = [-1, word];
	for (const [strong, weak] of GRADATION[av] ?? []) {
		const [from, to] = isStrong ? [weak, strong] : [strong, weak];
		const i = lastOf(word, from);
		if (i > at) [at, out] = [i, word.slice(0, i) + to + word.slice(i + from.length)];
	}
	return out;
}

export function isVowel(c: string | undefined): boolean {
	switch (c) {
		case "a":
		case "e":
		case "i":
		case "o":
		case "u":
		case "y":
		case "ä":
		case "ö":
		case "å":
			return true;
	}
	return false;
}

function weaken(w: string, av: string): string {
	if (av !== "D") return replaceLast(w, av, false);
	// "Kevätaika" is a time, "juhannustaika" is magic.
	const isTime = w.endsWith("aika") && (!w.endsWith("taika") || /(ajast|kevät|lyhyt|evät)aika$/.test(w));
	return w.endsWith("poika") || isTime ? `${w.slice(0, -3)}ja` : replaceLast(w, av, false);
}

function lastVowel(w: string): number {
	let i = w.length - 1;
	while (i >= 0 && !isVowel(w[i])) i--;
	return i;
}

function strengthen(w: string, av: string): string {
	if (av !== "D") return replaceLast(w, av, true);
	const i = lastVowel(w);
	return i < 0 ? w : `${w.slice(0, i)}k${w.slice(i)}`;
}

/** isBack goes by the letters of a word alone. */
export function isBack(w: string): boolean {
	// The y of "playboy" is said as an i.
	let i = w.length - 1;
	if (w[i] === "y" && isVowel(w[i - 1])) i--;
	for (; i >= 0; i--) {
		const c = w[i];
		if (c === "a" || c === "o" || c === "u") return true;
		if (c === "ä" || c === "ö" || c === "y") return false;
	}
	return false;
}

/** echo gives the vowel an ending such as -Vn repeats after w. */
function echo(w: string): string {
	const n = w.length - (w.endsWith("h") ? 1 : 0);
	const [y, z] = [w[n - 2], w[n - 1]];
	if (z === ":") return y ? letter(y) : "";
	if (z === "y" && y && "aeou".includes(y)) return "i";
	if (z === "é" || z === "è") return "e";
	return n ? (w[lastVowel(w)] ?? "") : "";
}

/** letter gives the last vowel in the name of a letter: "koo", "tee". */
function letter(c: string): string {
	c = lower(c);
	if ("aå".includes(c)) return "a";
	if ("hko".includes(c)) return "o";
	if ("ij".includes(c)) return "i";
	if ("qu".includes(c)) return "u";
	if ("yö".includes(c)) return c;
	return "äflmnrsxz".includes(c) ? "ä" : "e";
}

const LETTERS = new Set(["atk", "tv", "www", "oy", "oyj", "ry", "v", "r", "s"]);

/** isSpelled is true of a word said letter by letter, as "CD" is. */
function isSpelled(tn: number, w: string): boolean {
	if (tn !== 10 && tn !== 18) return false;
	const end = w.slice(w.lastIndexOf("-") + 1);
	return startsUpper(last(end)) || LETTERS.has(end);
}

/** Ending is an ending in which A, O and U follow vowel harmony and V repeats the last vowel. */
interface Ending {
	back: string;
	front: string;
	echoes: boolean;
}

function ending(s: string): Ending {
	const swap = (to: string) => s.replace(/[AOU]/g, (c) => to["AOU".indexOf(c)]);
	return { back: swap("aou"), front: swap("äöy"), echoes: s.includes("V") };
}

function attach(stem: string, end: Ending, back: boolean): string {
	const s = back ? end.back : end.front;
	if (!end.echoes) return stem + s;
	for (const c of s) stem += c === "V" ? echo(stem) : c;
	return stem;
}

/**
 * Change turns a word into a stem or form: "~2etAAn" takes the weak grade,
 * drops two letters and adds an ending. "^" takes the strong grade and "$"
 * shortens uo, yö and ie.
 */
class Change {
	private grade: string;
	private isSimple: boolean;
	private drop: number;
	private end: Ending;

	constructor(s: string) {
		const [, grade, simple, drop, end] = s.match(/^([~^]?)(\$?)(\d)(.*)$/)!;
		this.grade = grade;
		this.isSimple = simple !== "";
		this.drop = Number(drop);
		this.end = ending(end);
	}

	of(w: Word): string {
		const { grade, drop } = this;
		const word = grade === "~" ? w.weak : w.lemma;
		let s = drop ? word.slice(0, Math.max(0, word.length - drop)) : word;
		if (grade === "^") s = strengthen(s, w.av);
		if (this.isSimple) s = s.replace(/(?:uo|yö|ie)$/, (x) => (x === "ie" ? "e" : x[1]));
		s = attach(s, this.end, w.back);
		if (grade !== "~" || !w.gap) return s;
		// "Raa'an", "ko'oissa": a lost k leaves a mark between two of the same vowel.
		const [x, y, z, next] = [s[w.gap - 2], s[w.gap - 1], s[w.gap], s[w.gap + 1]];
		return y === z && isVowel(y) && (isVowel(x) || z === "i" || next === "i") ? `${s.slice(0, w.gap)}'${s.slice(w.gap)}` : s;
	}
}

const changes = (s: string) => s.split(",").map((x) => new Change(x));

/** Word is what the forms of one word are made from. */
interface Word {
	lemma: string;
	weak: string;
	av: string;
	back: boolean;
	/** gap is where the weak grade lost a k, or 0. */
	gap: number;
}

function wordOf(lemma: string, av: string, back: boolean): Word {
	const weak = weaken(lemma, av);
	let gap = 0;
	if (av === "D" && weak.length < lemma.length) {
		while (gap < weak.length && weak[gap] === lemma[gap]) gap++;
		if (gap === weak.length) gap = 0;
	}
	return { lemma, weak, av, back, gap };
}

/** Noun is how a type of nouns gets its stems, and the forms not made from those. */
interface Noun {
	strong: Change[];
	weak: Change[];
	pluralStrong: Change[];
	pluralWeak: Change[];
	/** own are the forms made on their own, in order. */
	own: [number, Change[]][];
	hasOwnInto: boolean;
}

const rows = (s: string) => s.trimEnd().split("\n").map((l) => l.split("|"));

function noun(c: string[]): Noun {
	const hasOwnInto = c[4] !== "=";
	return {
		strong: changes(c[1]),
		weak: changes(c[2]),
		pluralStrong: changes(c[5]),
		pluralWeak: changes(c[6]),
		own: [
			[F.PAR_SG, changes(c[3])],
			[F.ILL_SG, hasOwnInto ? changes(c[4]) : []],
			[F.GEN_PL, changes(c[7])],
			[F.PAR_PL, changes(c[8])],
			[F.ILL_PL, changes(c[9])],
		],
		hasOwnInto,
	};
}

const NOUNS = new Map(rows(nounRows).map((c) => [Number(c[0]), noun(c)]));
const VERBS = new Map<number, Change[][]>();
for (const [tn, ...c] of rows(verbRows)) {
	const same = VERBS.get(Number(tn)) ?? [];
	VERBS.set(Number(tn), [...same, c.map((s) => new Change(s))]);
}
const PRONOUNS = new Map(rows(pronounRows).map(([lemma, ...cells]) => [lemma, cells]));

/** HARMONY has the words whose vowels their letters don't tell: "a", "ä" or both, as in "analyysia" and "analyysiä". */
const HARMONY = new Map<string, string>();
for (const line of `${harmonyKotus}\n${harmonyOwn}`.split("\n")) {
	const [word, vowels] = line.split(" ");
	if (vowels && !line.startsWith("#")) HARMONY.set(word, vowels);
}

function listedHarmony(lemma: string): boolean | undefined {
	const vowels = HARMONY.get(lemma);
	return vowels && vowels !== "aä" ? vowels === "a" : undefined;
}

/** harmony is true of a word that takes back vowels. */
export function harmony(lemma: string): boolean {
	return listedHarmony(lemma) ?? isBack(lemma);
}

/** entryForms gives the forms of an entry. */
export function entryForms({ lemma, cut, specs, front }: Entry): Forms {
	const agreeing = agreeingForms(lemma);
	if (agreeing) return agreeing;
	const [pre, head] = [lemma.slice(0, cut), lemma.slice(cut)];
	const back = listedHarmony(lemma) ?? harmony(head);
	const isDouble = front.tn !== 0 && pre !== "";
	let out = new Forms(isDouble ? "" : pre);
	for (const s of specs) {
		if (!s.tn) continue;
		inflect(head, s, back, out);
		if (HARMONY.get(head) !== "aä") continue;
		inflect(head, s, !back, out);
		out.dedup(0);
	}
	if (isDouble) out = doubled(pre, front, out);
	if (!out.length) {
		out = new Forms();
		out.add(F.NOM_SG, lemma);
	}
	return out;
}

/** doubled puts before each form of heads the front in the same form. */
function doubled(pre: string, front: Spec, heads: Forms): Forms {
	const fronts = plainForms(pre, front);
	const out = new Forms();
	heads.tags.forEach((tag, i) => {
		for (const f of fronts.of(tag)) out.add(tag, f + heads.texts[i]);
	});
	// "Isoveljen" is as good as "isonveljen".
	if (pre === "iso" || pre === "oma") {
		heads.tags.forEach((tag, i) => {
			if (tag !== F.NOM_SG) out.add(tag, pre + heads.texts[i]);
		});
	}
	return out;
}

/** agreeingForms gives the forms of a word whose every part inflects, such as "kaksikymmentä". */
function agreeingForms(lemma: string): Forms | undefined {
	const hour = ["aamu", "ilta"].find((h) => lemma.startsWith(h)) ?? "";
	const rest = lemma.slice(hour.length);
	const parts = partsOf(rest);
	if (!parts || parts.length < 2 || !parts.some((p) => p.joins)) return;
	const all = parts.map((p) => plainForms(p.word, spec(p.tn, p.av)));
	const head = parts.findLastIndex((p) => p.tn !== 0);
	if (head < 0) return;
	const hasPlural = parts.every((p) => [0, 16, 38, 45].includes(p.tn));
	const out = new Forms(hour);
	out.add(F.NOM_SG, rest);
	for (const tag of all[head].tags) {
		if (tag === F.NOM_SG || (isPlural(tag) && !hasPlural)) continue;
		const texts = parts.map((p, i) => (p.tn ? all[i].first(tag) : p.word));
		if (texts.includes(undefined)) return;
		out.add(tag, texts.join(""));
	}
	out.dedup(0);
	return out;
}

/** fullForms adds the cases of a verb's participles to the forms of an entry. */
export function fullForms(e: Entry): Forms {
	const out = entryForms(e);
	if (!isVerb(e)) return out;
	const [pre, head] = [e.lemma.slice(0, e.cut), e.lemma.slice(e.cut)];
	for (const s of e.specs) if (s.tn) participles(plainForms(head, s), pre, out);
	return out;
}

export function plainForms(lemma: string, s: Spec): Forms {
	const out = new Forms();
	inflect(lemma, s, harmony(lemma), out);
	return out;
}

/** formsWith gives the forms of head after front, with back vowels or front ones. */
export function formsWith(front: string, head: string, s: Spec, back: boolean): Forms {
	const out = new Forms(front);
	inflect(head, s, back, out);
	return out;
}

/** inflect adds the forms of a word to out. */
function inflect(lemma: string, s: Spec, back: boolean, out: Forms): void {
	const from = out.length;
	// "Askele" is given the type of "askel".
	const tn = s.tn === 49 && lemma.endsWith("e") ? 48 : s.tn;
	const closed = closedBy(lemma);
	if (closed) {
		const base = plainForms(closed[0], s);
		base.tags.forEach((tag, i) => out.add(tag, base.texts[i] + closed[1]));
		return;
	}
	const own = tn === 38 && owned(lemma);
	if (own) {
		const base = plainForms(own[0], s);
		base.tags.forEach((tag, i) => {
			const text = withPossessive(base, tag, base.texts[i], own[1]);
			if (text !== undefined) out.add(tag, text);
		});
		return;
	}
	const grades = s.flags & GRADE_MAY_STAY ? [s.av, ""] : [s.av];
	const verb = VERBS.get(tn);
	const noun = NOUNS.get(tn);
	if (tn === 101) pronoun(lemma, out);
	else if (tn === 77 || tn === 78) {
		if (!defective(tn, lemma, back, out)) return;
	} else if (verb) {
		// These have one past only.
		const ways = lemma.endsWith("kaataa") || lemma === "entää" ? verb.slice(0, 1) : verb;
		for (const way of ways) for (const av of grades) verbForms(way, wordOf(lemma, av, back), out);
		if (ways.length > 1) out.dedup(from);
		verbFixes(lemma, from, out);
	} else if (noun) {
		for (const av of grades) nominal(noun, tn, lemma, av, back, from, out);
	}
	if (out.length === from) out.add(F.NOM_SG, lemma);
	if (s.flags & PLURAL_ONLY) out.keep(from, isPlural);
}

function nominal(t: Noun, tn: number, lemma: string, av: string, back: boolean, from: number, out: Forms): void {
	if (isPluralWord(tn, av, lemma)) {
		const one = singular(t, tn, lemma, av, back);
		if (one === undefined) return out.add(F.NOM_PL, lemma);
		const w = wordOf(one, av, back);
		out.add(F.STEM, t.strong[0].of(w));
		const at = out.length;
		nounForms(t, w, out);
		out.keep(at, isPlural);
		return;
	}
	if (isSpelled(tn, lemma)) return spellOut(lemma, tn === 18, out);
	const base = baseOf(tn, lemma);
	nounForms(t, wordOf(base ?? lemma, av, back), out);
	if (base === undefined) return nounFixes(tn, lemma, from, out);
	for (let i = from; i < out.length; i++) if (out.tags[i] === F.NOM_SG) out.set(i, lemma);
}

const LIENEE: Record<number, string> = {
	[F.PRES_3SG]: "on",
	[F.PRES_3PL]: "ovat",
	[F.POT_1SG]: "lienen",
	[F.POT_2SG]: "lienet",
	[F.POT_3SG]: "lienee",
	[F.POT_1PL]: "lienemme",
	[F.POT_2PL]: "lienette",
	[F.POT_3PL]: "lienevät",
};
/** PASSIVE are the forms of the passive. */
const PASSIVE = new Set([F.PRES_PASS, F.PAST_PASS, F.COND_PASS, F.POT_PASS, F.IMP_PASS, F.PCP_PRES_PASS, F.PCP_PAST_PASS]);

function verbFixes(lemma: string, from: number, out: Forms): void {
	if (lemma === "olla") {
		for (let i = from; i < out.length; i++) {
			const own = LIENEE[out.tags[i]];
			if (own) out.set(i, own);
		}
	}
	const pre = before(lemma, "seistä");
	if (pre === undefined) return;
	const like = new Forms();
	verbForms(VERBS.get(52)![0], wordOf(`${pre}seisoa`, "", true), like);
	for (let i = from; i < out.length; i++) {
		const tag = out.tags[i];
		const text = isInfinitive(tag) || PASSIVE.has(tag) ? undefined : like.first(tag);
		if (text !== undefined) out.set(i, text);
	}
}

const PARTICIPLES: [number, Spec][] = [
	[F.PCP_PRES_ACT, spec(10)],
	[F.PCP_PRES_PASS, spec(10)],
	[F.PCP_PAST_ACT, spec(47)],
	[F.PCP_PAST_PASS, spec(1)],
	[F.PCP_NEG, spec(34, "C")],
	[F.INF4, spec(38)],
];

/** participles adds each case of each participle in verb, and of its fourth infinitive, to out. */
function participles(verb: Forms, front: string, out: Forms): void {
	for (const [kind, s] of PARTICIPLES) {
		let before: string | undefined;
		for (const text of verb.of(kind)) {
			if (text === before) continue;
			before = text;
			const own = plainForms(text, kind === F.PCP_PAST_PASS ? spec(1, pastPassiveGrade(text)) : s);
			own.tags.forEach((tag, i) => {
				out.tags.push(tagOf(kind, tag));
				out.texts.push(front + own.texts[i]);
			});
		}
	}
}

/** ends makes a list of forms with their endings. */
const ends = (list: [number, string][]) => list.map(([f, s]): [number, Ending] => [f, ending(s)]);

const N = ending("n");
const NA = ending("nA");
const VN = ending("Vn");
const WEAK_SG = ends([[F.TRA_SG, "ksi"], [F.INE_SG, "ssA"], [F.ELA_SG, "stA"]]);
const WEAK_SG_REST = ends([[F.ADE_SG, "llA"], [F.ABL_SG, "ltA"], [F.ALL_SG, "lle"], [F.ABE_SG, "ttA"], [F.NOM_PL, "t"]]);
const WEAK_PL = ends([
	[F.TRA_PL, "ksi"], [F.INE_PL, "ssA"], [F.ELA_PL, "stA"], [F.ADE_PL, "llA"], [F.ABL_PL, "ltA"], [F.ALL_PL, "lle"], [F.ABE_PL, "ttA"],
	[F.INS_PL, "n"],
]);

function nounForms(t: Noun, w: Word, out: Forms): void {
	const { back } = w;
	const all = (list: [number, Ending][], stem: string) => {
		for (const [f, end] of list) out.add(f, attach(stem, end, back));
	};
	out.add(F.NOM_SG, w.lemma);
	for (let i = 0; i < t.strong.length && i < t.weak.length; i++) {
		const [strong, weak] = [t.strong[i].of(w), t.weak[i].of(w)];
		out.add(F.GEN_SG, attach(weak, N, back));
		out.add(F.ESS_SG, attach(strong, NA, back));
		all(WEAK_SG, weak);
		if (!t.hasOwnInto) out.add(F.ILL_SG, attach(strong, VN, back));
		all(WEAK_SG_REST, weak);
	}
	for (const [f, list] of t.own) for (const x of list) out.add(f, x.of(w));
	let before = "";
	for (let i = 0; i < t.pluralStrong.length && i < t.pluralWeak.length; i++) {
		const [strong, weak] = [t.pluralStrong[i].of(w), t.pluralWeak[i].of(w)];
		out.add(F.ESS_PL, attach(strong, NA, back));
		// "Laatikoina" and "laatikkoina", but only "laatikoissa".
		if (weak === before) continue;
		all(WEAK_PL, weak);
		before = weak;
	}
}

const SAID = [F.PAR_SG, F.ILL_SG, F.GEN_PL, F.PAR_PL, F.ILL_PL];
const SAID_CASES: [number, string][] = [[F.ESS_SG, "nA"], [F.TRA_SG, "ksi"], [F.INE_SG, "ssA"], [F.ELA_SG, "stA"], [F.ADE_SG, "llA"], [F.ABL_SG, "ltA"], [F.ALL_SG, "lle"], [F.ABE_SG, "ttA"]];
const SAID_REST = ends([
	[F.GEN_SG, "n"], [F.NOM_PL, "t"],
	...SAID_CASES.flatMap(([f, end]): [number, string][] => [[f, end], [f + CASES, `i${end}`]]),
	[F.INS_PL, "in"],
]);
const saidOwn = (list: string[]) => ends(list.map((end, i) => [SAID[i], end])).concat(SAID_REST);
const SAID_TA = saidOwn(["tA", "hVn", "iden", "itA", "ihin"]);
const SAID_VV = saidOwn(["VV", "VVn", "ien", "iA", "iin"]);

/** spellOut gives the forms of a word said letter by letter: "CD:n". */
function spellOut(lemma: string, isLong: boolean, out: Forms): void {
	const stem = `${lemma}:`;
	const back = isBack(echo(stem) || "e");
	out.add(F.NOM_SG, lemma);
	for (const [f, end] of isLong ? SAID_TA : SAID_VV) out.add(f, attach(stem, end, back));
}

/** isPluralWord is true of a word that is plural itself, such as "sakset". */
function isPluralWord(tn: number, av: string, lemma: string): boolean {
	if (!lemma.endsWith("t") || [22, 43, 44, 46].includes(tn)) return false;
	if (tn === 5) return av !== "" || (lemma.endsWith("it") && !["kredit", "crossfit", "tilsit", "sanskrit"].includes(lemma));
	return tn !== 47 || lemma.endsWith("eet");
}

const SINGULAR: [number, string][] = [[0, ""], [1, "i"], [1, ""], [1, "s"], [2, "nen"], [2, "s"], [3, "s"], [2, "n"], [2, "ut"], [2, "yt"]];

/** singular finds the word a plural such as "sakset" is of. */
function singular(t: Noun, tn: number, lemma: string, av: string, back: boolean): string | undefined {
	const w = lemma.slice(0, -1);
	if (tn === 27 || tn === 28) return `${strip(w, 2)}si`;
	if ((tn === 9 || tn === 10) && av === "D" && w.endsWith("ja")) return `${strip(w, 2)}ika`;
	let end = "";
	if (tn === 7 || tn === 16 || (tn >= 23 && tn <= 31)) end = "i";
	else if (tn === 38) end = "nen";
	else if (tn >= 39 && tn <= 42) end = "s";
	for (const base of [strengthen(w, av), w]) {
		for (const [n, add] of SINGULAR) {
			const s = strip(base, n) + add;
			for (const one of [s, weaken(s, av)]) if (one.endsWith(end) && t.weak[0].of(wordOf(one, av, back)) === w) return one;
		}
	}
}

/**
 * Part is a piece of a word whose every part inflects: as it is written, what
 * it is a form of, and how that inflects. A word needs one that joins.
 */
interface Part {
	written: string;
	word: string;
	tn: number;
	av: string;
	joins: boolean;
}

const part = (written: string, tn: number, av = "", joins = false, word = written): Part => ({ written, word, tn, av, joins });

const PARTS = [
	part("yksi", 31),
	part("kaksi", 31),
	part("kolme", 8),
	part("neljä", 10),
	part("viisi", 27),
	part("kuusi", 27),
	part("seitsemän", 10),
	part("kahdeksan", 10),
	part("yhdeksän", 10),
	part("kymmenen", 32, "", true),
	part("sata", 9, "F"),
	part("tuhat", 46),
	part("puoli", 26),
	part("pari", 5),
	part("kymmentä", 32, "", true, "kymmenen"),
	part("sataa", 9, "F", true, "sata"),
	part("tuhatta", 46, "", true, "tuhat"),
	part("toista", 0, "", true),
	part("ensimmäinen", 38),
	part("toinen", 38),
	...["yhdes", "kahdes", "kolmas", "neljäs", "viides", "kuudes", "seitsemäs", "kahdeksas", "yhdeksäs"].map((w) => part(w, 45)),
	...["kymmenes", "sadas", "tuhannes"].map((w) => part(w, 45, "", true)),
	part("jompi", 16, "H"),
	part("kumpi", 16, "H", true),
];

/** isAgreeing is true of a word whose every part inflects, as in "kaksikymmentä". */
export function isAgreeing(lemma: string): boolean {
	return (partsOf(lemma)?.length ?? 0) > 1;
}

/** partsOf takes a word apart, if it has nothing but PARTS. */
function partsOf(w: string): Part[] | undefined {
	if (!w) return [];
	for (const p of PARTS) {
		const rest = w.startsWith(p.written) && partsOf(w.slice(p.written.length));
		if (rest) return [p, ...rest];
	}
}

/** closedBy takes off what follows the endings of "kumpikin": "kummankin". */
function closedBy(lemma: string): [string, string] | undefined {
	for (const end of ["kin", "kaan", "ko", "kolmatta"]) {
		const base = before(lemma, end);
		if (base && (base === "kumpi" || base === "mones" || base.endsWith("nen"))) return [base, end];
	}
}

/** owned takes the possessive suffix off "toisensa": "toinen". */
function owned(lemma: string): [string, string] | undefined {
	const m = lemma.match(/^(.*)se(nsa|ni|si|mme|nne)$/);
	return m ? [`${m[1]}nen`, m[2]] : undefined;
}

/** baseOf gives what a word inflects from, if not from its lemma. */
function baseOf(tn: number, lemma: string): string | undefined {
	if (tn === 7 && lemma.endsWith("veli")) return `${strip(lemma, 1)}ji`;
	if (tn === 7 && lemma === "kolme") return "kolmi";
	// A loan word such as "blog" takes an i before its endings.
	if ((tn === 5 || tn === 6) && !isVowel(last(lemma))) return `${lemma}i`;
	// "Aamuseitsemän" is one too.
	if (/(seitsemän|kahdeksan|yhdeksän)$/.test(lemma)) return strip(lemma, 1);
	if (lemma.endsWith("kymmenen")) return strip(lemma, 2);
}

function nounFixes(tn: number, lemma: string, from: number, out: Forms): void {
	const own = (w: string) => before(lemma, w);
	const swap = (old: string, now: string) => out.swapStart(from, old, now);
	const find = (f: number) => out.tags.indexOf(f, from);
	if (tn === 28 && lemma.endsWith("si")) {
		const stem = strip(lemma, 2);
		if (stem && last(stem) !== "n") swap(`${stem}n`, stem + last(stem));
	}
	const best = own("paras");
	if (best !== undefined) {
		swap(`${best}paraa`, `${best}parhaa`);
		swap(`${best}parai`, `${best}parhai`);
	}
	if (lemma === "auer") swap("auere", "autere");
	if (lemma === "hapan") {
		swap("happamee", "happamaa");
		swap("happame", "happama");
		out.vary(from, "happama", "happame");
		swap("happamea", "happamee");
	}
	const food = own("ruoka");
	if (food !== undefined) {
		out.vary(from, `${food}ruoa`, `${food}ruua`);
		out.vary(from, `${food}ruoi`, `${food}ruui`);
	}
	if ((tn === 24 && lemma.endsWith("meri")) || (tn === 26 && lemma.endsWith("veri"))) out.set(find(F.PAR_SG), `${strip(lemma, 1)}ta`);
	if (tn === 25) {
		for (const [word, first] of [["lumi", "lunta"], ["liemi", "lientä"], ["toimi", "tointa"]]) {
			const pre = own(word);
			if (pre !== undefined) out.lead(from, F.PAR_SG, pre + first);
		}
	}
	if (lemma === "jumala") out.add(F.GEN_PL, "jumalten");
	const year = own("vuosi");
	if (year !== undefined) out.add(F.ESS_SG, `${year}vuonna`);
	if (tn === 23 && lemma === "moni") out.add(F.PAR_SG, "montaa");
	if (tn === 7 && lemma === "kaikki") {
		out.set(find(F.NOM_PL), "kaikki");
		out.add(F.GEN_PL, "kaikkein");
	}
	if (lemma === "kyse") out.keep(0, (tag) => !isPlural(tag));
	if (tn === 6 && isLongEnd(lemma)) {
		const back = isBack(out.first(F.PAR_PL) ?? "");
		out.lead(from, F.GEN_PL, `${lemma}en`);
		out.lead(from, F.PAR_PL, strip(lemma, 1) + (back ? "eja" : "ejä"));
	}
	if (tn === 18 && lemma.length > 1 && isVowel(lemma[lemma.length - 1]) && !isVowel(lemma[lemma.length - 2])) {
		const start = strip(lemma, 1).length;
		for (let i = from; i < out.length; i++) {
			const f = out.tags[i];
			if (isPlural(f) && f !== F.NOM_PL) out.lengthen(i, start, lemma);
		}
	}
}

/** isLongEnd is true of "bakteeri" and "hotelli", mostly "bakteereja" and not "bakteereita", but not of "paperi". */
function isLongEnd(lemma: string): boolean {
	const n = lemma.length;
	return !isVowel(lemma[n - 3]) || isVowel(lemma[n - 4]);
}

function pronoun(lemma: string, out: Forms): void {
	const starts = [F.NOM_SG, F.NOM_PL, F.ACC_SG, F.ACC_PL];
	PRONOUNS.get(lemma)?.forEach((column, i) => {
		column.split(" ").forEach((cell, k) => {
			for (const text of cell.split("/")) if (text && text !== "-") out.add(starts[i] + k, text);
		});
	});
}

export function pastPassiveGrade(w: string): string {
	if (w.length < 4 || w[w.length - 2] !== "t") return "";
	const c = w[w.length - 3];
	return ({ t: "C", l: "I", n: "J", r: "K" } as Record<string, string>)[c] ?? ("aeiouyäöh".includes(c) ? "F" : "");
}

const AISI = ending("Aisi");

/** defective gives the few forms of "kumajaa", and none for "palata", which has the type too for an old "palajaa". */
function defective(tn: number, lemma: string, back: boolean, out: Forms): boolean {
	const stem = before(lemma, "aa") ?? before(lemma, "ää");
	if (stem === undefined) return false;
	out.add(F.INF1, lemma);
	out.add(F.PRES_3SG, lemma);
	if (tn === 77) out.add(F.PAST_3SG, `${stem}i`);
	out.add(F.COND_3SG, attach(stem, AISI, back));
	return true;
}

/** negations gives the forms of "ei" and of words that end in it: "etten", "eivätkä". */
export function negations(lemma: string): string[] {
	const at = lemma.lastIndexOf("ei");
	if (at < 0) return [];
	return ["en", "et", "ei", "emme", "ette", "eivät"].map((no) => lemma.slice(0, at) + no + lemma.slice(at + 2));
}

/** The stems of a verb, in the order of verbs.txt, and those made from them. */
const [WEAK, THIRD, STRONG, PAST_WEAK, PAST, COND, NUT, PASS, SHORT, COMMAND, INF2, POT, INF2_INS, LEMMA] = Array.from({ length: 14 }, (_, i) => i);

/** VERB_FORMS are the forms of a verb in order, each with its stem and ending. */
const VERB_FORMS = (
	[
		[F.PRES_1SG, [[WEAK, "n"], [WEAK, "t"], [THIRD, ""], [WEAK, "mme"], [WEAK, "tte"], [STRONG, "vAt"], [PASS, ""]]],
		[F.PAST_1SG, [[PAST_WEAK, "n"], [PAST_WEAK, "t"], [PAST, ""], [PAST_WEAK, "mme"], [PAST_WEAK, "tte"], [PAST, "vAt"], [SHORT, "iin"]]],
		[F.COND_1SG, [[COND, "sin"], [COND, "sit"], [COND, "si"], [COND, "simme"], [COND, "sitte"], [COND, "sivAt"], [SHORT, "Aisiin"]]],
		[F.POT_1SG, [[POT, "n"], [POT, "t"], [POT, "e"], [POT, "mme"], [POT, "tte"], [POT, "vAt"], [SHORT, "Aneen"]]],
		[F.IMP_2SG, [[WEAK, ""], [COMMAND, "kOOn"], [COMMAND, "kAAmme"], [COMMAND, "kAA"], [COMMAND, "kOOt"], [SHORT, "AkOOn"]]],
		[F.INF1, [[LEMMA, ""], [INF2, ""], [INF2_INS, "en"], [SHORT, "AessA"]]],
		[F.INF3_INE, [[STRONG, "mAssA"], [STRONG, "mAstA"], [STRONG, "mAAn"], [STRONG, "mAllA"], [STRONG, "mAttA"], [STRONG, "mAn"]]],
		[F.INF4, [[STRONG, "minen"], [STRONG, "vA"], [SHORT, "AvA"], [NUT, ""], [SHORT, "U"], [STRONG, "mA"], [STRONG, "mAtOn"]]],
	] as [number, [number, string][]][]
).flatMap(([first, row]) => row.map(([stem, end], i): [number, number, Ending] => [first + i, stem, ending(end)]));

function verbForms(way: Change[], w: Word, out: Forms): void {
	const stems = way.map((x) => x.of(w));
	stems.push(`${strip(stems[NUT], 2)}e`, stems[INF2].replace(/(essa)+$/, "").replace(/(essä)+$/, ""), w.lemma);
	for (const [f, stem, end] of VERB_FORMS) out.add(f, attach(stems[stem], end, w.back));
}

export function backIn(all: Forms, form: string): boolean {
	for (const f of [F.INE_SG, F.ESS_SG, F.INF1, F.INE_PL, F.PRES_PASS]) {
		const first = all.first(f);
		if (first !== undefined) return isBack(first);
	}
	return isBack(form);
}

/** harmonised gives an ending with front vowels, unless back. */
export function harmonised(back: boolean, s: string): string {
	return back ? s : s.replaceAll("a", "ä").replaceAll("o", "ö");
}

/**
 * possessiveStem gives what of a form stays before a possessive suffix, and
 * whether -nsa may be short after it: "talossaan" but "talonsa".
 */
export function possessiveStem(all: Forms, tag: number, form: string): [string, boolean] | undefined {
	if (tag > F.ABE_PL || tag === F.NONE) return;
	if (tag === F.NOM_SG || tag === F.GEN_SG || tag === F.NOM_PL) {
		const essive = all.first(F.ESS_SG);
		const stem = essive === undefined ? all.first(F.STEM) : strip(essive, 2);
		return stem === undefined ? undefined : [stem, false];
	}
	// What a case is, whatever its number.
	const inCase = tag > F.ABE_SG ? tag - CASES : tag;
	if (inCase === F.ILL_SG || inCase === F.GEN_SG) return form.endsWith("n") ? [strip(form, 1), false] : undefined;
	if (inCase === F.TRA_SG) return form.endsWith("i") ? [`${strip(form, 1)}e`, true] : undefined;
	return [form, true];
}

export function withPossessive(all: Forms, tag: number, form: string, suffix: string): string | undefined {
	const found = possessiveStem(all, tag, form);
	if (!found) return;
	const [stem, isShort] = found;
	if (suffix !== "nsa") return stem + suffix;
	const [y, z] = [last(strip(stem, 1)), last(stem)];
	if (!y) return;
	return isShort && z !== y ? `${stem + z}n` : stem + harmonised(backIn(all, form), "nsa");
}

/** Endings are the possessive suffix and the clitic of a word, if it has them. */
export interface Endings {
	possessive: string;
	clitic: string;
}

/** spell adds a possessive suffix and a clitic to a form of the word all are the forms of. */
export function spell(all: Forms, tag: number, form: string, { possessive, clitic }: Endings): string | undefined {
	const out = possessive ? withPossessive(all, tag, form, possessive) : form;
	return out === undefined || !clitic ? out : out + harmonised(backIn(all, out), clitic);
}

/** Comparison holds the comparative and superlative of an adjective and the adverbs made of all three degrees. */
export interface Comparison {
	better: string[];
	best: string[];
	adverb: string[];
	more: string[];
	most: string[];
}

/** compare makes the comparison of an adjective from its forms. */
export function compare(all: Forms, { lemma, cut, specs }: Entry): Comparison | undefined {
	const [pre, head] = [lemma.slice(0, cut), lemma.slice(cut)];
	if (head === "paras" || head.endsWith("vuotias") || specs.some((s) => [16, 36, 37, 45].includes(s.tn) || s.tn >= 50)) return;
	const own = (...words: string[]) => words.map((s) => pre + s);
	if (head === "hyvä") return { better: own("parempi"), best: own("paras"), adverb: own("hyvin"), more: own("paremmin"), most: own("parhaiten") };
	if (head === "pitkä") {
		const more = own("pidemmin", "pitemmin");
		return { better: own("pidempi", "pitempi"), best: own("pisin"), adverb: own("pitkästi"), more, most: own("pisimmin") };
	}
	const stems = unique(all.of(F.GEN_SG).map((s) => strip(s, 1)));
	if (!stems.length || stems.some((s) => s.length < 2)) return;
	const c: Comparison = { better: [], best: [], adverb: [], more: [], most: [] };
	for (const stem of stems) {
		const [y, z] = [stem[stem.length - 2], stem[stem.length - 1]];
		const isShort = (z === "a" || z === "ä") && (!isVowel(y) || y === "å") && syllables(stem.slice(cut)).length === 2;
		// "Raa'an" but "raaempi".
		const s = stem.replaceAll("'", "");
		const more = isShort ? `${strip(s, 1)}e` : s;
		const most = eniten(s, y, z, specs[0].tn);
		c.better.push(`${more}mpi`);
		c.best.push(`${most}in`);
		c.adverb.push(`${stem}sti`);
		c.more.push(`${more}mmin`);
		c.most.push(`${most}immin`);
	}
	return c;
}

/** eniten gives what a superlative is made of, from a stem and its last two letters. */
function eniten(s: string, y: string, z: string, tn: number): string {
	if (z === "i") return `${strip(s, y === "i" ? 2 : 1)}e`;
	if (z === "e" && tn === 27) return `${strip(s, 2)}s`;
	return "aäe".includes(z) || y === z ? strip(s, 1) : s;
}

export function comparative(w: string): Forms {
	return plainForms(w, spec(16, "H"));
}

/** superlative gives the forms of "suurin", but only "paras" for "paras". */
export function superlative(w: string): Forms {
	return w.endsWith("in") ? plainForms(w, spec(36)) : new Forms();
}

const isSyllabic = (c: string | undefined) => isVowel(c) || (c !== undefined && "éèêüõàáô".includes(c));

/** isTogether is true if the vowels at i and i+1 are in one syllable. */
function isTogether(w: string, i: number, isFirst: boolean): boolean {
	const [a, b] = [w[i], w[i + 1]];
	if (a === b) return true;
	if (w[i + 2] === b) return false;
	if ((b === "i" && "aeouyäö".includes(a)) || (b === "y" && "ao".includes(a))) return true;
	if ((a === "i" && b === "e") || (a === "u" && b === "o") || (a === "y" && b === "ö")) return isFirst;
	if (!(b === "u" && "aeio".includes(a)) && !(b === "y" && "eiäö".includes(a))) return false;
	return isFirst || i + 2 >= w.length || isSyllabic(w[i + 2]) || isSyllabic(w[i + 3]);
}

/** syllables cuts a word that is not a compound into syllables. */
export function syllables(word: string): string[] {
	const w = lowerAll(word);
	const next = (i: number) => {
		while (i < w.length && !isSyllabic(w[i])) i++;
		return i;
	};
	const out: string[] = [];
	let from = 0;
	for (let i = next(0); i < w.length; ) {
		const end = i + (i + 1 < w.length && isSyllabic(w[i + 1]) && isTogether(w, i, !out.length) ? 2 : 1);
		i = next(end);
		if (i >= w.length) break;
		const to = i > end && isAlphabetic(w[i - 1]) ? i - 1 : i;
		out.push(word.slice(from, to));
		from = to;
	}
	out.push(word.slice(from));
	return out;
}
