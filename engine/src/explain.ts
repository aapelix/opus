/** Explains a word in any form: "talossanikin" is talo + ssa + ni + kin. */

import { isOld, type Index, type Rec } from "./dict.ts";
import {
	ADJ, ADV, CASES, F, NEG, NUM, POSTP, PREP, PRON, compare, comparative, harmonised, isParticiple, isPast, isPotential, isPresent, isVerb, isVowel,
	negations, pastPassiveGrade, personOf, plainForms, possessiveStem, spec, superlative,
	type Entry, type Forms,
} from "./morph.ts";
import { before, hasSpace, last, norm, runes, strip, tail, unique } from "./text.ts";

/** Piece is a part of a form and what it means, if it means something. */
export interface Piece {
	text: string;
	means: string;
}

/** Reading is a way to make a form of an entry. Its first piece is the lemma, or a form that can't be cut. */
interface Reading {
	id: number;
	pieces: Piece[];
}

/** Cut is what a form means without an ending, or else its endings. */
type Cut = [string, Piece[]];

/** The names of the cases in the order of F, each with what it answers. */
const NAMES = [
	["nominatiivi", "kuka? mikä?"],
	["genetiivi", "kenen? minkä?"],
	["partitiivi", "ketä? mitä?"],
	["essiivi", "minä? millaisena?"],
	["translatiivi", "miksi? millaiseksi?"],
	["inessiivi", "missä?"],
	["elatiivi", "mistä?"],
	["illatiivi", "mihin?"],
	["adessiivi", "millä?"],
	["ablatiivi", "miltä?"],
	["allatiivi", "mille?"],
	["abessiivi", "mitä ilman?"],
];
/** ENDS are the endings of the cases from the essive on. The illative has many. */
const ENDS = ["na", "ksi", "ssa", "sta", "", "lla", "lta", "lle", "tta"];
const WHO = ["minä", "sinä", "hän", "me", "te", "he"];
const PERSONS = ["n", "t", "", "mme", "tte", "vat"];
const THIRD = "hänen tai heidän";
const OWNERS: Record<string, string> = { ni: "minun", si: "sinun", nsa: THIRD, nsä: THIRD, mme: "meidän", nne: "teidän" };
/** CLITICS are in groups, the last in a word first. */
const CLITICS = [
	[["han", "pehmentää tai muistuttaa"], ["s", "tuttavallinen sävy"]],
	[["ko", "kysymys"], ["pa", "painottaa"]],
	[["kin", "myös"], ["kaan", "myöskään"]],
];
const DONE = "partisiippi: joka on tehty";
const PLURAL = "monikko";
const PLURAL_GENITIVES = ["tten", "den", "ten", "en", "n"];

const piece = (text: string, means: string): Piece => ({ text, means });

/** cut takes an ending off, with back or front vowels. */
function cut(w: string, end: string): [string, string] | undefined {
	const at = w.length - end.length;
	const tail = w.slice(Math.max(0, at));
	return at >= 0 && (tail === end || tail === harmonised(false, end)) ? [w.slice(0, at), tail] : undefined;
}

/** passive takes off a passive ending, which may start with one t or two. */
function passive(w: string, end: string): string | undefined {
	const c = cut(w, end);
	return c && (c[0].endsWith("t") ? w.slice(c[0].length - 1) : c[1]);
}

/** withoutClitics gives each way to take clitics off, none first. */
function withoutClitics(w: string): [string, Piece[]][] {
	let out: [string, Piece[]][] = [[w, []]];
	CLITICS.forEach((group, i) => {
		for (const [w, after] of [...out]) {
			for (const [end, means] of group) {
				const c = cut(w, end);
				if (c && runes(c[0]) > 1) out.push([c[0], [piece(c[1], `liite: ${means}`), ...after]]);
			}
		}
		// An s is only after another clitic: "onkos".
		if (i === 1) out = out.filter(([, p]) => p[0]?.text !== "s");
	});
	return out;
}

/** owner reads the possessive suffix that w has after stem. */
function owner(w: string, stem: string, isShort: boolean): Piece | undefined {
	if (!w.startsWith(stem)) return;
	const end = w.slice(stem.length);
	const vowel = last(stem);
	const who = Object.hasOwn(OWNERS, end) ? OWNERS[end] : isShort && vowel && last(strip(stem, 1)) !== vowel && end === `${vowel}n` ? THIRD : "";
	return who ? piece(end, `omistusliite: ${who}`) : undefined;
}

const caseName = (i: number) => NAMES[i].join(": ");

/** ending is a cut with one ending. */
function ending(text: string | undefined, means: string): Cut | undefined {
	return text === undefined ? undefined : ["", [piece(text, means)]];
}

function several(c: [string, string] | undefined, means: string): Cut | undefined {
	if (!c) return;
	const mark = /[ij]$/.test(c[0]) ? [piece(c[0].slice(-1), PLURAL)] : [];
	return ["", [...mark, piece(c[1], means)]];
}

/** caseOf cuts a form in a case, which lacks its last n before a possessive suffix. */
function caseOf(all: Forms, f: number, form: string, isOwned: boolean): Cut | undefined {
	switch (f) {
		case F.NOM_SG:
			return ["nominatiivi", []];
		case F.GEN_SG:
			if (isOwned) return ["genetiivi", []];
			break;
		case F.NOM_PL:
			return isOwned ? ["monikon nominatiivi", []] : ending(cut(form, "t")?.[1], PLURAL);
		case F.ACC_SG:
		case F.ACC_PL:
			return ending(cut(form, "t")?.[1], "akkusatiivi: kenet?");
		case F.INS_PL:
			return several(cut(form, "n"), "instruktiivi: miten?");
	}
	const n = f - F.NOM_SG;
	const i = n % CASES;
	if (n >= CASES) return several(pluralEnd(all, i, form, isOwned), caseName(i));
	return ending(singularEnd(all, i, form, isOwned)?.[1], caseName(i));
}

const cutIf = (form: string, end: string, f: (stem: string) => boolean) => {
	const c = cut(form, end);
	return c && f(c[0]) ? c : undefined;
};

function singularEnd(all: Forms, i: number, form: string, isOwned: boolean): [string, string] | undefined {
	// "Meidän".
	if (i === 1) return cutIf(form, "dan", (s) => s.endsWith("ei")) ?? cut(form, "n");
	if (i !== 2) return anyEnd(all.of(F.ESS_SG), i, form, isOwned);
	const names = all.of(F.NOM_SG);
	return cutIf(form, "tta", (s) => names.includes(s)) ?? cut(form, "ta") ?? cut(form, "a");
}

function pluralEnd(all: Forms, i: number, form: string, isOwned: boolean): [string, string] | undefined {
	if (i === 2) return cutIf(form, "ta", (s) => s.endsWith("i")) ?? cut(form, "a");
	if (i !== 1) return anyEnd(all.of(F.ESS_PL), i, form, isOwned);
	for (const e of PLURAL_GENITIVES) {
		const c = cut(form, isOwned ? strip(e, 1) : e);
		if (c) return c;
	}
}

/** anyEnd cuts the ending of a case that is the same in both numbers. */
function anyEnd(essives: string[], i: number, form: string, isOwned: boolean): [string, string] | undefined {
	if (i === 4 && isOwned) return cut(form, "kse");
	if (i !== 7) return cut(form, ENDS[i - 3]);
	const stem = essives.map((s) => strip(s, 2)).find((s) => form.startsWith(s) && form !== s);
	return stem === undefined ? undefined : [stem, form.slice(stem.length)];
}

const THIRD_INFINITIVE = new Map([
	[F.INF3_INE, ["ssa", caseName(5)]],
	[F.INF3_ELA, ["sta", caseName(6)]],
	[F.INF3_ILL, ["an", caseName(7)]],
	[F.INF3_ADE, ["lla", caseName(8)]],
	[F.INF3_ABE, ["tta", caseName(11)]],
	[F.INF3_INS, ["n", "instruktiivi"]],
]);
const COMMANDS = new Map([
	[F.IMP_3SG, ["koon", "käsky: hän"]],
	[F.IMP_1PL, ["kaamme", "käsky: me"]],
	[F.IMP_2PL, ["kaa", "käsky: te"]],
	[F.IMP_3PL, ["koot", "käsky: he"]],
]);
const WITHOUT_ENDING = new Map([
	[F.IMP_2SG, "käsky: sinä tai kielteinen preesens: en, et, ei"],
	[F.INF1, "perusmuoto"],
	[F.PRES_3SG, "hän, preesens"],
]);

/** verbOf cuts a finite form or infinitive as caseOf does. */
function verbOf(all: Forms, f: number, form: string): Cut | undefined {
	const two = (end: string, means: string, mark: string, first: string): Cut | undefined => {
		const c = cut(form, end);
		const m = c && cut(c[0], mark);
		return m && ["", [piece(m[1], first), piece(c[1], means)]];
	};
	const bare = WITHOUT_ENDING.get(f);
	if (bare) return [bare, []];
	const command = COMMANDS.get(f);
	if (command) return ending(cut(form, command[0])?.[1], command[1]);
	const third = THIRD_INFINITIVE.get(f);
	if (third) return two(third[0], third[1], "ma", "3. infinitiivi");
	switch (f) {
		case F.IMP_PASS:
			return ending(passive(form, "takoon"), "käsky: passiivi");
		case F.INF2_INE:
			return two("ssa", "inessiivi: milloin?", "e", "2. infinitiivi");
		case F.INF2_INS:
			return two("n", "instruktiivi: miten?", "e", "2. infinitiivi");
		case F.INF2_PASS: {
			const c = cut(form, "ssa");
			const mark = c && passive(c[0], "tae");
			return mark === undefined ? undefined : ["", [piece(mark, "2. infinitiivi, passiivi"), piece(c![1], "inessiivi: milloin?")]];
		}
		case F.PRES_PASS:
			return ending(tail(form, 4), "passiivi, preesens");
		case F.PAST_PASS:
			return ending(passive(form, "tiin"), "passiivi, imperfekti");
		case F.COND_PASS:
			return ending(passive(form, "taisiin"), "passiivi, konditionaali");
		case F.POT_PASS:
			return ending(passive(form, "taneen"), "passiivi, potentiaali");
	}
	return finite(all, f, form);
}

function finite(all: Forms, f: number, form: string): Cut | undefined {
	const p = personOf(f);
	const c = p === undefined ? undefined : cut(form, PERSONS[p]);
	if (!c) return;
	if (isPresent(f)) return ending(c[1], `${WHO[p!]}, preesens`);
	const [mark, name] = markOf(all, f, c[0], p!);
	if (mark === undefined) return;
	return p === 2 ? ending(mark, `${name}, hän`) : ["", [piece(mark, name), piece(c[1], WHO[p!])]];
}

/** markOf gives the mark of a tense or mood at the end of a stem, and its name. */
function markOf(all: Forms, f: number, stem: string, p: number): [string | undefined, string] {
	if (isPotential(f)) return [tail(stem, p === 2 ? 3 : 2), "potentiaali: ehkä"];
	if (!isPast(f)) return [cut(stem, "isi")?.[1], "konditionaali"];
	// "Haluta" has "si", but "nousta" only "i".
	const base = cut(all.first(F.INF1) ?? "", "ta")?.[0];
	const isLong = base !== undefined && isVowel(last(base));
	const si = cutIf(stem, "si", (s) => isLong && !s.endsWith("t"));
	return [(si ?? cut(stem, "i"))?.[1], "imperfekti"];
}

/** Each form that "ei" shortens: how much shorter it gets, its ending then, and what it means. */
const NEGATED = new Map<number, [number, string, string]>([
	[F.PRES_PASS, [2, "", "passiivin kielteinen preesens: ei"]],
	[F.COND_PASS, [2, "taisi", "passiivin kielteinen konditionaali: ei"]],
	[F.POT_PASS, [2, "tane", "passiivin kielteinen potentiaali: ei"]],
	[F.IMP_PASS, [2, "tako", "passiivin kielteinen käsky: älköön"]],
	[F.IMP_3SG, [2, "ko", "kielteinen käsky: älköön, älkää"]],
	[F.POT_3SG, [1, "", "kielteinen potentiaali: ei"]],
]);

/** negated tells what w is, if it is what is left of a form after "ei": "käytetään" but "ei käytetä". */
function negated(f: number, form: string, w: string): Cut | undefined {
	const found = NEGATED.get(f);
	if (!found || strip(form, found[0]) !== w) return;
	const [, end, means] = found;
	return ending(end === "" ? tail(w, 2) : end === "ko" ? cut(w, end)?.[1] : passive(w, end), means);
}

/** isAlike saves making forms of x that can't be w. */
const isAlike = (x: string, w: string) => w.startsWith(norm(strip(x, 3)));

const PARTICIPLES: [number, number, string[], string][] = [
	[F.PCP_PRES_ACT, 10, ["va"], "partisiippi: joka tekee"],
	[F.PCP_PRES_PASS, 10, ["ttava", "tava"], "partisiippi: jota tehdään tai pitää tehdä"],
	[F.PCP_PAST_ACT, 47, ["nut", "nyt"], "partisiippi: joka on tehnyt"],
	[F.PCP_PAST_PASS, 1, ["ttu", "tty", "tu", "ty"], DONE],
	[F.PCP_AGENT, 10, ["ma"], "partisiippi: jonkun tekemä"],
	[F.PCP_NEG, 34, ["maton"], "partisiippi: jota ei ole tehty"],
	[F.INF4, 38, ["minen"], "teonnimi: tekeminen"],
];

/** Match looks for the ways to make a word of an entry. */
class Match {
	readonly out: Reading[] = [];
	private w: string;
	private id: number;
	private lemma: string;

	constructor(w: string, id: number, lemma: string) {
		this.w = w;
		this.id = id;
		this.lemma = lemma;
	}

	/**
	 * push adds a reading with the endings of made, which come before those of
	 * the form itself. A form that can't be cut is shown whole.
	 */
	private push(made: Piece[], form: string, cut: Cut | undefined, name = "", own?: Piece): void {
		const pieces = cut ? [piece(this.lemma, made.length ? "" : cut[0]), ...made, ...cut[1]] : [piece(form, name)];
		if (own) pieces.push(own);
		this.out.push({ id: this.id, pieces });
	}

	entry(r: Rec, all: Forms): void {
		if (r.pos & NEG) {
			const person = negations(r.lemma).indexOf(this.w);
			if (person >= 0) this.push([], this.w, undefined, WHO[person]);
		} else if (isVerb(r)) {
			this.verb(all);
			for (const [kind, tn, ends, means] of PARTICIPLES) this.participle(kind, tn, ends, means, all);
		} else if (r.specs[0].tn === 0 || r.specs[0].tn === 99) {
			this.rigid(r, all);
		} else {
			this.nominal(all);
			if (r.pos & (ADJ | PRON)) this.compared(all, r);
		}
	}

	private nominal(all: Forms, made: Piece[] = []): void {
		const { w } = this;
		all.tags.forEach((t, i) => {
			if (t >= F.STEM) return;
			const form = norm(all.texts[i]);
			const n = t - F.NOM_SG;
			const name = () => (n < 2 * CASES ? `${n >= CASES ? "monikon " : ""}${NAMES[n % CASES][0]}` : "");
			if (form === w) this.push(made, form, caseOf(all, t, form, false), name());
			const found = possessiveStem(all, t, form);
			const own = found && owner(w, norm(found[0]), found[1]);
			if (own) {
				const ends = caseOf(all, t, found[0], true);
				if (ends && t === F.PAR_SG && made.some((p) => p.means === DONE)) ends[1][0].means = "partitiivi: tekemisen jälkeen";
				this.push(made, found[0], ends, name(), own);
			}
			if (t === F.ESS_PL) {
				const stem = strip(form, 2);
				const own = owner(w, `${stem}ne`, true);
				const ends: Cut = ["", [piece("i", PLURAL), piece("ne", "komitatiivi: minkä kanssa?")]];
				if (own) this.push(made, form, stem.endsWith("i") ? ends : undefined, "komitatiivi", own);
			}
		});
	}

	private verb(all: Forms): void {
		const { w } = this;
		all.tags.forEach((f, i) => {
			if (f < F.PRES_1SG || f > F.PCP_NEG || f === F.INF4 || isParticiple(f)) return;
			const form = norm(all.texts[i]);
			if (form === w) this.push([], form, verbOf(all, f, form));
			const no = negated(f, form, w);
			if (no) this.push([], form, no);
			if (f === F.INF2_INE || f === F.INF3_ADE || f === F.INF3_ABE) {
				const own = owner(w, form, true);
				if (own) this.push([], form, verbOf(all, f, form), "", own);
			}
			if (f !== F.INF1 && f !== F.INF3_INE) return;
			const [stem, end, means] =
				f === F.INF1
					? [form, "kse", "1. infinitiivin pitkä muoto: jotta"]
					: [strip(form, 5), harmonised(form.endsWith("a"), "maisilla"), "5. infinitiivi: juuri tekemässä"];
			const own = owner(w, stem + end, true);
			if (own) this.push([], form, ending(end, means), "", own);
		});
	}

	private participle(kind: number, tn: number, ends: string[], means: string, all: Forms): void {
		for (const x of unique(all.of(kind).filter((x) => isAlike(x, this.w)))) {
			const s = spec(tn, kind === F.PCP_PAST_PASS ? pastPassiveGrade(x) : kind === F.PCP_NEG ? "C" : "");
			const end = ends.map((e) => cut(x, e)?.[1]).find((e) => e !== undefined) ?? tail(x, 3);
			const forms = plainForms(x, s);
			const made = [piece(end, means)];
			this.nominal(forms, made);
			if (kind !== F.INF4 && kind !== F.PCP_AGENT) this.compared(forms, { lemma: x, cut: 0, specs: [s], front: spec() }, made);
		}
	}

	/** rigid is for words of no type, some of which inflect after all. */
	private rigid(r: Rec, all: Forms): void {
		const { w } = this;
		const lemma = norm(r.lemma);
		if (r.pos & (ADV | PREP | POSTP)) {
			// "Kanssani" and "mukaansa" are made of words with no other forms.
			const stem = before(lemma, "n") ?? lemma;
			const own = owner(w, stem, stem === lemma);
			if (own) this.push([], stem, ["", []], "", own);
		}
		const tn = r.pos & NUM && r.lemma.endsWith("s") ? 45 : r.lemma.endsWith("nen") ? 38 : /[aä]s$/.test(r.lemma) ? 41 : 0;
		if (tn) this.nominal(plainForms(r.lemma, spec(tn)));
		else if (all.length > 1) this.nominal(all);
		else if (lemma === w) this.push([], w, ["", []]);
	}

	/** compared looks for the word among the degrees of an adjective or participle. */
	private compared(all: Forms, entry: Entry, made: Piece[] = []): void {
		const { w } = this;
		const c = compare(all, entry);
		if (!c) return;
		const adverbs: [string[], string, string][] = [[c.adverb, "sti", "miten?"], [c.more, "mmin", "miten? vertailu"], [c.most, "immin", "miten? eniten"]];
		for (const [words, end, means] of adverbs) {
			for (const s of words) if (norm(s) === w) this.push(made, s, ending(cut(s, end)?.[1], means), means);
		}
		for (const x of c.better) if (isAlike(x, w)) this.nominal(comparative(x), [...made, piece("mpi", "vertailu: enemmän")]);
		for (const x of c.best) if (isAlike(x, w)) this.nominal(superlative(x), [...made, piece("in", "vertailu: eniten")]);
	}
}

/** readings gives the ways to make a word of the entries that isKept takes. */
function readings(ix: Index, word: string, isKept: (r: Rec) => boolean = () => true): Reading[] {
	const w = norm(word);
	if (hasSpace(w)) return [];
	return withoutClitics(w).flatMap(([stem, clitics]) =>
		ix.around(stem).flatMap((id) => {
			const r = ix.rec(id);
			if (!isKept(r)) return [];
			const match = new Match(stem, id, r.lemma);
			match.entry(r, ix.allForms(id));
			for (const { pieces } of match.out) pieces.push(...clitics);
			return match.out;
		}),
	);
}

/** entriesOf gives the entries w is some form of, those with the fewest pieces first, and old ones only if no other is. */
export function entriesOf(ix: Index, w: string): number[] {
	const ways = readings(ix, w).sort((a, b) => a.pieces.length - b.pieces.length);
	const found = unique(ways.map((r) => r.id));
	const recent = found.filter((id) => !isOld(ix.rec(id).source));
	return recent.length ? recent : found;
}

/** explain gives the ways to make w of a lemma. Those with the same pieces are one, which tells what each may mean. */
export function explain(ix: Index, lemma: string, w: string): Piece[][] {
	const out = new Map<string, Piece[]>();
	const key = norm(lemma);
	for (const { pieces } of readings(ix, w, (r) => norm(r.lemma) === key)) {
		const texts = pieces.map((p) => p.text).join("\0");
		const same = out.get(texts);
		if (!same) {
			out.set(
				texts,
				pieces.map((p) => ({ ...p })),
			);
			continue;
		}
		pieces.forEach(({ means }, i) => {
			const a = same[i];
			if (means && a.means !== means && !a.means.split(" tai ").includes(means)) a.means = a.means ? `${a.means} tai ${means}` : means;
		});
	}
	return [...out.values()];
}
