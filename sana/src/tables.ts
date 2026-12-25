/** The inflection tables of a word's page. */

import {
	ADJ, CASES, F, NEG, SUBST, compare, entryForms, isAgreeing, isVerb, negations, withPossessive, type Comparison, type Forms, type Rec,
} from "./engine.ts";
import { range, strip, unique } from "./text.ts";

type Cell = string[];
type Row = [string, Cell[]];

export interface Table {
	title: string;
	cols: string[];
	rows: [string, string[]][];
}

export interface Panel {
	label: string;
	tables: Table[];
}

const CASE_NAMES = [
	...["nominatiivi", "genetiivi", "partitiivi", "essiivi", "translatiivi", "inessiivi", "elatiivi", "illatiivi"],
	...["adessiivi", "ablatiivi", "allatiivi", "abessiivi"],
];
const PERSONS = ["minä", "sinä", "hän", "me", "te", "he", "passiivi"];
const COMMANDED = ["sinä", "hän", "me", "te", "he", "passiivi"];
const TENSES = ["preesens", "imperfekti", "perfekti", "pluskvamperfekti"];
const OWNERS = ["ni", "si", "nsa", "mme", "nne"];
const NOT = ["en", "et", "ei", "emme", "ette", "eivät", "ei"];
const NOT_COMMANDED = ["älä", "älköön", "älkäämme", "älkää", "älkööt", "älköön"];

const PRESENT = 0;
const PAST = 1;
const CONDITIONAL = 2;
const POTENTIAL = 3;
const PASSIVE = 6;
/** OLLA is "olla" in each mood and person. */
const OLLA = [
	["olen", "olet", "on", "olemme", "olette", "ovat"],
	["olin", "olit", "oli", "olimme", "olitte", "olivat"],
	["olisin", "olisit", "olisi", "olisimme", "olisitte", "olisivat"],
	["lienen", "lienet", "lienee", "lienemme", "lienette", "lienevät"],
];
/** MOODS are the first forms of each. */
const MOODS = [F.PRES_1SG, F.PAST_1SG, F.COND_1SG, F.POT_1SG];

/** table leaves out empty rows, and is none if all are empty. */
function table(title: string, cols: string[], rows: Row[]): Table[] {
	const full = rows.filter(([, cells]) => cells.some((c) => c.length));
	return full.length ? [{ title, cols, rows: full.map(([label, cells]) => [label, cells.map((c) => c.join(", "))]) }] : [];
}

const all = (forms: Forms, f: number): Cell => unique(forms.of(f));

/** ends drops n letters from each text of a form and adds an ending. */
const ends = (forms: Forms, f: number, n: number, end = ""): Cell => forms.of(f).map((s) => strip(s, n) + end);

const after = (first: string, v: Cell): Cell => unique(v.map((s) => `${first} ${s}`));

/**
 * comitative is always plural and has a possessive suffix. "Toisensa" and
 * "kumpikin" have none. Both parts of a word may take it: "isoineveljineen".
 */
function comitative(forms: Forms, owner: string, both: boolean): Cell {
	const end = `ne${owner === "nsa" ? "en" : owner}`;
	const stems = forms.of(F.ESS_PL).filter((s) => /n[aä]$/.test(s));
	return unique(stems.map((s) => (both ? s.slice(0, -2).replace(/in[aä]/g, "ine") : s.slice(0, -2)) + end));
}

function participles(forms: Forms, person: number): Cell {
	if (person === PASSIVE) return ends(forms, F.PCP_PAST_PASS, 0);
	return person < 3 ? ends(forms, F.PCP_PAST_ACT, 0) : ends(forms, F.PCP_PAST_ACT, 2, "eet");
}

const perfect = (forms: Forms, mood: number, person: number): Cell =>
	after(OLLA[mood][person === PASSIVE ? 2 : person], participles(forms, person));

function negative(forms: Forms, mood: number, person: number): Cell {
	if (mood === PAST) return after(NOT[person], participles(forms, person));
	let [f, n] = [F.POT_1SG, 1];
	if (person === PASSIVE) [f, n] = [MOODS[mood] + PASSIVE, 2];
	else if (mood === PRESENT) [f, n] = [F.IMP_2SG, 0];
	else if (mood === CONDITIONAL) [f, n] = [F.COND_3SG, 0];
	return after(NOT[person], ends(forms, f, n));
}

function negativePerfect(forms: Forms, mood: number, person: number): Cell {
	const past = person >= 3 && person < PASSIVE ? "olleet" : "ollut";
	return after(`${NOT[person]} ${["ole", past, "olisi", "liene"][mood]}`, participles(forms, person));
}

function nounTable(forms: Forms, both: boolean): Table[] {
	const rows = CASE_NAMES.map((c, i): Row => [c, [all(forms, F.NOM_SG + i), all(forms, F.NOM_PL + i)]]);
	rows.push(["instruktiivi", [[], all(forms, F.INS_PL)]]);
	if (forms.first(F.ESS_PL) !== undefined && forms.first(F.ACC_SG) === undefined) {
		rows.push(["komitatiivi", [[], comitative(forms, "nsa", both)]]);
	}
	rows.push(["akkusatiivi", [all(forms, F.ACC_SG), all(forms, F.ACC_PL)]]);
	return table("", ["yksikkö", "monikko"], rows);
}

function comparisonTable(lemma: string, c: Comparison): Table[] {
	return table(
		"Vertailu",
		["positiivi", "komparatiivi", "superlatiivi"],
		[
			["adjektiivi", [[lemma], c.better, c.best]],
			["adverbi", [c.adverb, c.more, c.most]],
		],
	);
}

function possessiveTables(forms: Forms, both: boolean): Table[] {
	const COLS = ["minun", "sinun", "hänen, heidän", "meidän", "teidän"];
	const owned = (tag: number, owner: string) => unique(forms.of(tag).flatMap((s) => withPossessive(forms, tag, s, owner) ?? []));
	const rows = range(0, 2 * CASES).map((i): Row => [CASE_NAMES[i % CASES], OWNERS.map((o) => owned(F.NOM_SG + i, o))]);
	rows.push(["komitatiivi", OWNERS.map((o) => comitative(forms, o, both))]);
	return [...table("Yksikkö", COLS, rows.slice(0, CASES)), ...table("Monikko", COLS, rows.slice(CASES))];
}

const byPerson = (title: string, cols: string[], f: (person: number) => Cell[]) =>
	table(
		title,
		cols,
		PERSONS.map((name, p) => [name, f(p)]),
	);

const one = (title: string, rows: [string, Cell][]) =>
	table(
		title,
		[""],
		rows.map(([label, c]) => [label, [c]]),
	);

type OfPerson = (mood: number, person: number) => Cell;

/** moods makes the tables of what now and before give for a mood and person, and of the commands. */
function moods(now: OfPerson, before: OfPerson, command: (person: number) => Cell): Table[] {
	const mood = (title: string, m: number) => byPerson(title, ["preesens", "perfekti"], (p) => [now(m, p), before(m, p)]);
	return [
		...byPerson("Indikatiivi", TENSES, (p) => [now(PRESENT, p), now(PAST, p), before(PRESENT, p), before(PAST, p)]),
		...mood("Konditionaali", CONDITIONAL),
		...mood("Potentiaali", POTENTIAL),
		...one(
			"Imperatiivi",
			COMMANDED.map((name, p) => [name, command(p)]),
		),
	];
}

function negativeTables(forms: Forms): Table[] {
	const command = (p: number) => {
		const texts = p === 0 ? ends(forms, F.IMP_2SG, 0) : ends(forms, p === 5 ? F.IMP_PASS : F.IMP_3SG, 2);
		return after(NOT_COMMANDED[p], texts);
	};
	return moods(
		(m, p) => negative(forms, m, p),
		(m, p) => negativePerfect(forms, m, p),
		command,
	);
}

function verbTables(forms: Forms): Table[] {
	const get = (f: number) => all(forms, f);
	const fifth = forms.of(F.INF3_INE).map((s) => strip(s, 3) + (s.endsWith("a") ? "isillaan" : "isillään"));
	return [
		...moods(
			(m, p) => get(MOODS[m] + p),
			(m, p) => perfect(forms, m, p),
			(p) => get(F.IMP_2SG + p),
		),
		...one("Infinitiivit", [
			["1. infinitiivi", get(F.INF1)],
			["1. pitkä muoto (hän)", unique(ends(forms, F.INF1, 0, "kseen"))],
			["2. inessiivi", get(F.INF2_INE)],
			["2. instruktiivi", get(F.INF2_INS)],
			["2. passiivi", get(F.INF2_PASS)],
			["3. inessiivi", get(F.INF3_INE)],
			["3. elatiivi", get(F.INF3_ELA)],
			["3. illatiivi", get(F.INF3_ILL)],
			["3. adessiivi", get(F.INF3_ADE)],
			["3. abessiivi", get(F.INF3_ABE)],
			["3. instruktiivi", get(F.INF3_INS)],
			["4. infinitiivi", get(F.INF4)],
			["5. infinitiivi (hän)", fifth],
		]),
		...one("Partisiipit", [
			["nykyisyys, aktiivi", get(F.PCP_PRES_ACT)],
			["nykyisyys, passiivi", get(F.PCP_PRES_PASS)],
			["menneisyys, aktiivi", get(F.PCP_PAST_ACT)],
			["menneisyys, passiivi", get(F.PCP_PAST_PASS)],
			["agenttipartisiippi", get(F.PCP_AGENT)],
			["kielteinen partisiippi", get(F.PCP_NEG)],
		]),
	];
}

const alone = (tables: Table[]): Panel[] => tables.map((t) => ({ label: t.title, tables: [t] }));

export function panels(r: Rec): Panel[] {
	if (r.pos & NEG) {
		const forms = negations(r.lemma);
		const rows = PERSONS.slice(0, forms.length).map((person, i): [string, Cell] => [person, [forms[i]]]);
		return alone(one("Persoonamuodot", rows));
	}
	const forms = entryForms(r);
	if (forms.texts.length <= 1) return [];
	if (isVerb(r)) return [...alone(verbTables(forms)), { label: "Kielteiset", tables: negativeTables(forms) }].filter((p) => p.tables.length);
	const both = r.front.tn !== 0 || isAgreeing(r.lemma);
	const comparison = r.pos & ADJ ? compare(forms, r) : undefined;
	const owned = !r.pos || r.pos & SUBST;
	return [
		{ label: "Sijamuodot", tables: nounTable(forms, both) },
		{ label: "Vertailu", tables: comparison ? comparisonTable(r.lemma, comparison) : [] },
		{ label: "Omistusmuodot", tables: owned ? possessiveTables(forms, both) : [] },
	].filter((p) => p.tables.length);
}
