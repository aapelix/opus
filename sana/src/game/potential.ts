/** Turns "Hän ehkä tulee." to "Hän tullee." It gives up on a sentence that it is not sure of. */

import { F, SUBST, formOf, isCommand, isFinite, isPast, isPotential, personOf, type Index } from "../engine.ts";
import { lowerFirst, norm, strip, unique, upperFirst } from "../text.ts";

const MAYBE = ["ehkä", "kai", "kenties", "luultavasti", "todennäköisesti", "varmaankin"];
/** TIED are words that an adverb after them belongs to. */
const TIED = ["totta", "hyvin", "erittäin", "melko", "varsin", "mitä", "tai", "ja", "ellei", "jos", "vaan"];
const MIGHT = ["saattaa", "taitaa"];
const NOT = ["en", "et", "ei", "emme", "ette", "eivät"];
/** SURE are words that no doubt goes with. */
const SURE = ["varmasti", "ilmeisesti", "tietenkin", "tietysti", "varmaan", "valitettavasti", "toivottavasti", "nähtävästi", "onneksi"];
/** NAMES are names that the dictionary knows as other words. */
const NAMES = ["tom", "ken", "jumala"];
/** UNFIT are words that start a clause, which needs a comma, tell a habit, or forbid. */
const UNFIT = [
	...["että", "ettei", "etten", "mitä", "mikä", "joka", "jotka", "jossa", "jota", "kun", "jos", "koska", "vaikka", "kuka", "missä"],
	...["aina", "usein", "älä", "älkää", "älköön", "älkööt", "älkäämme"],
];
const OWNER = ["minun", "sinun", "hänen", "meidän", "teidän", "heidän"];
const LIENEE = ["lienen", "lienet", "lienee", "lienemme", "lienette", "lienevät", "lienee"];
const PASSIVE = 6;

/** Word is a word of a sentence and the entries and forms it can be. */
interface Word {
	text: string;
	forms: [number, number][];
}

const is = (w: Word, f: number) => w.forms.some((x) => x[1] === f);
const hasFinite = (w: Word) => w.forms.some((x) => isFinite(x[1]));
const isDone = (w?: Word) => !!w && (is(w, F.PCP_PAST_ACT) || is(w, F.PCP_PAST_PASS));
const isOf = (ix: Index, w: Word, lemmas: string[]) => w.forms.some((x) => lemmas.includes(ix.rec(x[0]).lemma));

const texts = (ix: Index, id: number, f: number) => unique(ix.allForms(id).of(f));

/** isSubject is false of adverbs, which have no other form. */
const isSubject = (ix: Index, w: Word) => w.forms.some(([id, f]) => f === F.NOM_SG && texts(ix, id, F.GEN_SG).length);

/** verb gives the one finite form in the present or past that the word is. The third person of many verbs is also their infinitive. */
function verb(w: Word): [number, number] | undefined {
	const own = w.forms.find((x) => isFinite(x[1]));
	if (!own) return;
	const [id, f] = own;
	const isSame = ([i, x]: [number, number]) =>
		(i === id && x === f) || isCommand(x) || isPotential(x) || (i === id && x === F.INF1 && f === F.PRES_3SG);
	return f <= F.PAST_PASS && w.forms.every(isSame) ? own : undefined;
}

/** infinitive gives the entry of a word that can only be an infinitive. */
function infinitive(w: Word): number | undefined {
	const id = w.forms.find((x) => x[1] === F.INF1)?.[0];
	return w.forms.every((x) => x[0] === id && [F.INF1, F.PRES_3SG].includes(x[1])) ? id : undefined;
}

/** done gives the participles that follow "lienee". */
function done(ix: Index, id: number, person: number): string[] {
	if (person === PASSIVE) return texts(ix, id, F.PCP_PAST_PASS);
	const all = texts(ix, id, F.PCP_PAST_ACT);
	return person < 3 ? all : all.map((s) => `${strip(s, 2)}eet`);
}

/** agrees is false when many do something but the verb is in the singular. */
function agrees(words: Word[], verb: number, f: number): boolean {
	const isMany = (w: Word) => is(w, F.NOM_PL) || w.text === "ja";
	return !(f === F.PRES_3SG || f === F.PAST_3SG) || !words.slice(0, verb).some(isMany);
}

/** Change is what takes the place of some of the words: one of the texts. */
type Change = Map<number, string[]>;

const GONE = [""];

/** find looks from a place on, but not far. */
function find(words: Word[], from: number, fits: (w: Word) => boolean): number | undefined {
	for (let i = from; i < Math.min(words.length, from + 3); i++) if (fits(words[i])) return i;
}

/** might changes "saattaa tulla". */
function might(ix: Index, words: Word[]): Change | undefined {
	const i = words.findIndex((w) => {
		const v = verb(w);
		return v && MIGHT.includes(ix.rec(v[0]).lemma);
	});
	if (i < 0) return;
	const f = verb(words[i])![1];
	const person = personOf(f)!;
	if (!agrees(words, i, f)) return;
	const j = find(words, i + 1, (w) => is(w, F.INF1));
	const id = j === undefined ? undefined : infinitive(words[j]);
	if (j === undefined || id === undefined) return;
	// "saattaa istua ja lukea" has two verbs to change.
	const joined =
		words.slice(j, -1).some((w) => ["ja", "tai", "sekä", "vai"].includes(w.text)) && words.slice(j + 1).some((w) => is(w, F.INF1));
	const isClear = (w: Word, k: number) => k === i || is(w, F.INF1) || !hasFinite(w);
	const isHedged = (w: Word) => NOT.includes(w.text) || MAYBE.includes(w.text);
	if (joined || !words.every(isClear) || words.some(isHedged)) return;
	// "Sen saattaa rikkoa" is what anyone can do, and it has no potential.
	if ((f === F.PRES_3SG || f === F.PAST_3SG) && ix.rec(id).lemma !== "olla") {
		if (!words.some((w, k) => k !== i && k !== j && isSubject(ix, w))) return;
	}
	if (!isPast(f)) {
		return new Map([
			[i, texts(ix, id, F.POT_1SG + person)],
			[j, GONE],
		]);
	}
	if (isDone(words[j + 1])) return;
	return new Map([
		[i, [LIENEE[person]]],
		[j, done(ix, id, person)],
	]);
}

/** maybe changes "ehkä tulee" and "ei ehkä tule". */
function maybe(ix: Index, words: Word[]): Change | undefined {
	const i = words.findIndex((w) => MAYBE.includes(w.text));
	if (i < 0 || words.slice(i + 1).some((w) => MAYBE.includes(w.text))) return;
	if ((i > 0 && TIED.includes(words[i - 1].text)) || words.some((w) => isOf(ix, w, MIGHT))) return;
	const isNear = (k: number) => i === 0 || Math.abs(i - k) === 1;
	const not = words.findIndex((w) => NOT.includes(w.text));
	if (not >= 0) {
		const j = find(words, not + 1, (w) => is(w, F.IMP_2SG) || is(w, F.PCP_PAST_ACT));
		if (j === undefined) return;
		const w = words[j];
		const id = w.forms[0][0];
		const other = words.some((w, n) => n !== j && hasFinite(w));
		if (other || !(isNear(not) || isNear(j)) || w.forms.some((x) => x[0] !== id)) return;
		let said = texts(ix, id, F.POT_1SG).map((s) => strip(s, 1));
		if (is(w, F.PCP_PAST_ACT) && !is(w, F.IMP_2SG)) {
			if (isDone(words[j + 1])) return;
			said = [`liene ${w.text}`];
		}
		return new Map([
			[i, GONE],
			[j, said],
		]);
	}
	const k = words.findIndex(hasFinite);
	const own = k >= 0 && !words.slice(k + 1).some(hasFinite) ? verb(words[k]) : undefined;
	if (!own) return;
	const [id, f] = own;
	const person = personOf(f)!;
	const be = ix.rec(id).lemma === "olla";
	if (!agrees(words, k, f) || !isNear(k) || (be && isPast(f) && words.some(isDone))) return;
	const said = isPast(f) ? done(ix, id, person).map((p) => `${LIENEE[person]} ${p}`) : texts(ix, id, F.POT_1SG + person);
	return new Map([
		[i, GONE],
		[k, said],
	]);
}

/** read takes a plain sentence apart. */
function read(ix: Index, text: string): Word[] | undefined {
	if (!/^[\p{Alphabetic} -]*\.$/u.test(text)) return;
	const body = text.slice(0, -1).split(" ");
	const words = body.map(norm);
	// "meidän puolue" is spoken Finnish for "meidän puolueemme".
	const isUnowned = (w: string) => w === "kanssa" || ix.analyse(w).some((a) => !a.possessive && ix.posOf(ix.rec(a.id).lemma) === SUBST);
	if (words.some((w) => UNFIT.includes(w)) || words.some((w, i) => i > 0 && OWNER.includes(words[i - 1]) && isUnowned(w))) return;
	return body.map((w, i) => {
		const known = ix.analyse(w);
		const isBare = known.every((a) => !a.clitic);
		// A name keeps its capital letter.
		const isCommon = i === 0 && known.some((a) => /^\p{Lowercase}/u.test(ix.rec(a.id).lemma));
		return {
			text: isCommon ? lowerFirst(w) : w,
			forms: isBare ? known.flatMap((a) => a.tags.map((t): [number, number] => [a.id, formOf(t)])) : [],
		};
	});
}

/** potential gives the ways to say a sentence in the potential mood. */
export function potential(ix: Index, text: string): string[] | undefined {
	const words = read(ix, text);
	const change = words && (might(ix, words) ?? maybe(ix, words));
	if (!change) return;
	let out = [""];
	words.forEach((w, i) => {
		const said = change.get(i) ?? [w.text];
		out = out.flatMap((o) => said.map((s) => (o && s ? `${o} ${s}` : o + s)));
	});
	return out.length ? out.map((s) => `${upperFirst(s)}.`) : undefined;
}

/** doubt adds a word such as "ehkä" or "saattaa" to a sentence that is sure. */
export function doubt(ix: Index, text: string, way: bigint): string | undefined {
	const words = read(ix, text);
	if (!words || words.some((w) => NOT.includes(w.text) || SURE.includes(w.text))) return;
	const k = words.findIndex(hasFinite);
	const own = k < 0 ? undefined : verb(words[k]);
	// People know what they do themselves.
	if (!own || [F.PRES_1SG, F.PRES_1PL, F.PAST_1SG, F.PAST_1PL].includes(own[1])) return;
	const [id, f] = own;
	const said = words.map((w) => w.text);
	if (way % 2n === 0n) {
		const [other] = ix.byLemma(MIGHT[(way / 2n) % 4n === 3n ? 1 : 0]);
		if (other === undefined) return;
		said[k] = `${texts(ix, other, f)[0]} ${texts(ix, id, F.INF1)[0]}`;
	} else {
		const first = (way / 2n) % 3n === 0n && !isOf(ix, words[0], NAMES);
		const at = first ? 0 : k + 1 === words.length ? k : k + 1;
		said.splice(at, 0, MAYBE[Number((way / 6n) % BigInt(MAYBE.length))]);
	}
	return `${upperFirst(said.join(" "))}.`;
}
