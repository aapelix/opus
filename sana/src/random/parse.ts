/**
 * Takes plain sentences apart: what each word is, which of them is the verb of
 * a clause and what the verb has with it. It gives up on a sentence that it is
 * not sure of.
 */

import { ABBR, ADJ, ADV, CONJ, F, NEG, NUM, POSTP, PREP, PRON, SUBST, VERB } from "../engine.ts";
import { caseOf, formOf, isFinite, personOf, type Analysis, type Index } from "../engine.ts";
import { norm, startsUpper, unique, words } from "../text.ts";

/** What a verb can have with it: a total object, a partial one or none, words in some cases, another verb, or a clause. */
export const TOTAL = 1;
export const PARTIAL = 1 << 1;
export const ALONE = 1 << 2;
const INTO = 1 << 3;
const FROM = 1 << 4;
const ONTO = 1 << 5;
const OFF = 1 << 6;
const BECOMING = 1 << 7;
const BEING = 1 << 8;
const DO = 1 << 9;
const TO_DO = 1 << 10;
const FROM_DOING = 1 << 11;
const DOING = 1 << 12;
const THAT = 1 << 13;
const ASK = 1 << 14;
/** These tell of the verb: it has a subject, or is in the first or second person, the passive or a command. */
export const SUBJECT = 1 << 15;
export const PERSON = 1 << 16;
export const PASSIVE = 1 << 17;
export const COMMAND = 1 << 18;

/** A word is taken to be of the entry that is this many times as common as the others it could be of. */
const SURE = 20;

const NOT: Record<string, number> = {
	en: F.PRES_1SG,
	et: F.PRES_2SG,
	ei: F.PRES_3SG,
	emme: F.PRES_1PL,
	ette: F.PRES_2PL,
	eivät: F.PRES_3PL,
	enkä: F.PRES_1SG,
	etkä: F.PRES_2SG,
	eikä: F.PRES_3SG,
	emmekä: F.PRES_1PL,
	ettekä: F.PRES_2PL,
	eivätkä: F.PRES_3PL,
};
const set = (s: string) => new Set(s.split(" "));
/** PLAIN are verbs that stay as they are, as no other verb is used like them. */
const PLAIN = set(
	"olla voida saada tulla pitää täytyä saattaa taitaa mahtaa näyttää tuntua kannattaa sattua tehdä käydä tarvita sopia " +
		"suhtautua kohdella käyttäytyä",
);
/** The subject of these is in the genitive. */
const NEEDED = set("pitää täytyä kannattaa sopia");
/** KEPT are nouns and adjectives that stay as they are, as they are more like pronouns or adverbs, or need a genitive. */
const KEPT = set(
	"aika kerta osa puoli mieli apu lisä tapa kohta määrä joukko hetki suhde syy mahdollisuus vuoro loppu alku muoto nimi " +
		"kello ikä oma eri koko ensi viime itse pelkkä sellainen tällainen tuollainen millainen toinen viimeinen seuraava ainoa " +
		"valmis täysi vuorokausi keskiaika pari numero prosentti aste kerros edellinen ensimmäinen samanlainen erilainen yksi " +
		"kaltainen mukainen mittainen muotoinen pituinen tyyppinen kokoinen näköinen oloinen värinen ikäinen levyinen korkuinen " +
		"hintainen laatuinen painoinen arvoinen tapainen luonteinen moinen henkinen kuuluinen vastainen aikainen peräinen niminen " +
		"luokka tuhat miljoona paksuinen sävyinen suuruinen syvyinen suuntainen puoleinen kestoinen vuotinen jäseninen " +
		"kyseinen erinäinen kantoinen vele para latvia veljes akka eukko koltta ainu pakana kiina yhteys vastuu huoli pakko ämmä siitin",
);
const MANY = set("paljon vähän enemmän vähemmän lisää tarpeeksi hieman runsaasti liikaa monta");
/** VERY are adverbs that stand before an adjective. */
const VERY = set("erittäin hyvin melko todella liian niin aivan varsin hieman kovin oikein täysin melkoisen erityisen aika tosi");
/** STUCK go with a few words only. */
const STUCK = set("kimppuun ohi vastaan kohtaan ennallaan hengissä yhteen irti kiinni luota naimisiin naimisissa pien");
/** WHEN start a clause that needs another. */
const WHEN = set("koska kun jos vaikka että jotta kunnes");
const JOINTS = set("ja tai mutta vaan sekä eli joten vai sillä");
const ASKING = set("mitä mikä miten missä mistä mihin miksi milloin kuka kenen ketä kuinka minne kumpi");

export type Kind =
	| "noun"
	| "adjective"
	| "verb"
	/** plain is one of PLAIN. */
	| "plain"
	| "not"
	| "name"
	| "pronoun"
	| "number"
	/** kept is a noun or adjective that stays. */
	| "kept"
	| "before"
	| "after"
	| "adverb"
	| "other";

/** Bits of cases. */
const bit = (...cases: number[]) => cases.reduce((b, c) => b | (1 << c), 0);
const NOM = bit(F.NOM_SG, F.NOM_PL);
const GEN = bit(F.GEN_SG, F.GEN_PL);
const PAR = bit(F.PAR_SG, F.PAR_PL);
const ESS = bit(F.ESS_SG, F.ESS_PL);
const TRA = bit(F.TRA_SG, F.TRA_PL);
const ACC = bit(F.ACC_SG, F.ACC_PL);
const COMPLEMENT_CASES = [
	[bit(F.ILL_SG, F.ILL_PL), INTO],
	[bit(F.ELA_SG, F.ELA_PL), FROM],
	[bit(F.ALL_SG, F.ALL_PL), ONTO],
	[bit(F.ABL_SG, F.ABL_PL), OFF],
	[TRA, BECOMING],
	[ESS, BEING],
];

/** isOne is true if only one bit is set. */
const isOne = (bits: number) => (bits & (bits - 1)) === 0;

function bitsOf(tags: number[]): number {
	return bit(...tags.filter((t) => t >= F.NOM_SG && t <= F.ACC_SG));
}

export class Token {
	/** gap is what stands between the word and the one before it. */
	readonly gap: string;
	readonly text: string;
	readonly key: string;
	kind: Kind = "other";
	lemma = "";
	tags: number[] = [];
	possessive = "";
	clitic = "";
	group: number | undefined;
	cases = 0;

	constructor(gap: string, text: string) {
		this.gap = gap;
		this.text = text;
		this.key = norm(text);
	}

	is(f: number): boolean {
		return this.tags.includes(f);
	}

	participle(f: number): number | undefined {
		return this.tags.find((t) => formOf(t) === f && [F.NOM_SG, F.NOM_PL].includes(caseOf(t))) ?? (this.is(f) ? f : undefined);
	}

	get isVerb(): boolean {
		return this.kind === "verb" || this.kind === "plain";
	}

	has(cases: number): boolean {
		return (this.cases & cases) !== 0;
	}

	/** goesWith is true of a word that agrees with the next one. */
	goesWith(next?: Token): boolean {
		return !!next && ["adjective", "pronoun", "number", "kept"].includes(this.kind) && next.gap === " " && this.has(next.cases);
	}

	/** finite gives the form of a verb that can be the only one of its clause. */
	get finite(): number | undefined {
		return this.tags.map(formOf).find(isFinite);
	}
}

/** Act is a verb of a clause, the form it is in and what it has. */
export interface Act {
	at: number;
	tag: number;
	takes: number;
}

export interface Clause {
	/** acts are the verbs that have a meaning of their own. */
	acts: Act[];
	/** isUnsure is true if a word could be an object or belong with the next. */
	isUnsure: boolean;
	isUnsuited: boolean;
	person: number;
	hasSubject: boolean;
}

/** isKept is true of words that no random word stands for. */
export function isKept(lemma: string): boolean {
	return KEPT.has(lemma) || lemma.endsWith("empi");
}

/** Known is what the words of the examples are. */
export interface Known {
	counts: Uint32Array;
	/** names has the forms of names, in lower case. */
	names: Map<string, number[]>;
	groups: Map<string, number>;
	/** proper has the words that are mostly written as names. */
	proper: Set<string>;
}

export class Lexis {
	private ix: Index;
	private known: Known;

	constructor(ix: Index, known: Known) {
		this.ix = ix;
		this.known = known;
	}

	/** tokens tells what each word is, if all are known for sure. */
	tokens(text: string): Token[] | undefined {
		let at = 0;
		const out: Token[] = [];
		for (const [from, to] of words(text)) {
			const gap = text.slice(at, from);
			if (out.length ? gap !== " " && gap !== ", " : gap) return;
			const t = this.token(gap, text.slice(from, to));
			if (!t) return;
			out.push(t);
			at = to;
		}
		// "Hän meni kauppaan ja." was cut short.
		if (!this.pair(out) || (out.length && this.ix.posOf(out[out.length - 1].lemma) & CONJ)) return;
		return [".", "!", "?"].includes(text.slice(at)) ? out : undefined;
	}

	/**
	 * pair reads each word with those next to it, as "iso" is an adjective in
	 * "liian iso" and in "iso talo". It is false if some do not agree.
	 */
	private pair(t: Token[]): boolean {
		for (let i = t.length - 1; i >= 0; i--) {
			const [w, last, after] = [t[i], t[i - 1] as Token | undefined, t[i + 1] as Token | undefined];
			const isVery = !!last && w.gap === " " && VERY.has(last.key);
			const next = after?.gap === " " && ["noun", "adjective", "kept"].includes(after.kind) ? after : undefined;
			const agrees = !!next?.has(w.cases);
			// "Vihainen äidille" is fine, but "vihaisille äitiä" is not.
			const isBare = w.has(NOM | PAR | GEN);
			const isOdd = !isBare && w.kind === "adjective" && !w.has(ESS | TRA);
			const isAlone = !agrees && !!next && (isOdd || (isBare && next.has(NOM | PAR | GEN)));
			// "Vanhan" needs a noun, or another adjective after a comma or "ja".
			const isBound = w.kind === "adjective" && w.cases !== 0 && !w.has(NOM | PAR | ESS | TRA);
			const goesOn = !!after && (after.gap === ", " || JOINTS.has(after.key));
			if ((isBound && !agrees && !goesOn) || (w.kind === "adjective" && after?.kind === "after")) return false;
			// "Monella eri tavalla", not "monella eri tavoilla".
			if (w.key === "eri" && last && after && last.cases && !last.has(after.cases)) return false;
			const isCounted = !!next?.has(PAR);
			// "Suurin" looks like "suurin joukoin".
			if (w.is(F.INS_PL)) {
				if (w.kind !== "adjective" || !next?.has(bit(F.NOM_SG))) return false;
				w.cases = bit(F.NOM_SG);
				w.tags = [F.INS_PL];
				continue;
			}
			const isEither = w.kind === "noun" && (this.ix.posOf(w.lemma) & ADJ) !== 0;
			if (isEither && isAlone) return false;
			// "Hän on vanha" but "hän on Matin vanha tuttu".
			const isOwned = !!last?.has(GEN);
			const afterIs = t.slice(0, i).findLast((x) => x.isVerb)?.lemma === "olla";
			const isHead = !!last?.goesWith(w);
			const isTold = w.has(NOM | bit(F.PAR_PL)) && !isOwned && !isHead && afterIs;
			if (isEither && (isVery || agrees || isTold)) w.kind = "adjective";
			// "Vuonna" needs a number or a word such as "ensi".
			if (w.key === "vuonna" && !isHead) return false;
			// "Yli miljardia" needs a number.
			if (["yli", "alle"].includes(w.key) && isCounted) return false;
			// "Lasi vettä" needs a word such as "lasi".
			if (w.kind === "noun" && w.has(NOM) && isCounted) return false;
			if ((isVery && w.kind === "noun") || (w.kind === "adjective" && isAlone)) return false;
		}
		return true;
	}

	private token(gap: string, text: string): Token | undefined {
		const out = new Token(gap, text);
		const { key } = out;
		if (startsUpper(text)) {
			const cases = this.known.names.get(key);
			if (cases && (gap || !this.ix.lookup(key).length)) {
				out.kind = "name";
				out.tags = [...cases];
				out.cases = bitsOf(cases);
				return out;
			}
			if (gap || cases || this.known.proper.has(key)) return;
		}
		if (key in NOT) {
			out.kind = "not";
			return out;
		}
		const found = this.ix.analyse(key);
		// "Hyvin" is not a form of "hyvä" here.
		const still = found.find((a) => {
			const r = this.ix.rec(a.id);
			return r.lemma === key && !(r.pos & (SUBST | ADJ | VERB | PRON | NUM));
		});
		const of = still ? [still] : this.meant(found);
		if (!of) return;
		const [{ id, possessive, clitic }] = of;
		if (of.some((a) => a.possessive !== possessive || a.clitic !== clitic)) return;
		out.lemma = this.ix.rec(id).lemma;
		[out.possessive, out.clitic] = [possessive, clitic];
		out.tags = unique(of.flatMap((a) => a.tags));
		out.group = this.known.groups.get(out.lemma);
		const kind = this.kind(out);
		if (!kind) return;
		out.kind = kind;
		if ((kind === "noun" || kind === "adjective") && !out.tags.every((t) => bitsOf([t]) || caseOf(t))) return;
		// "Pituudeltaan" is used with a few words only.
		if (kind === "noun" && possessive && (out.is(F.ABL_SG) || out.is(F.ABL_PL))) out.kind = "kept";
		if (!["before", "after", "adverb", "other"].includes(kind)) out.cases = bitsOf(out.tags);
		return out;
	}

	/** meant finds the one word that a form is of. */
	private meant(found: Analysis[]): Analysis[] | undefined {
		const lemma = (a: Analysis) => this.ix.rec(a.id).lemma;
		const count = (a: Analysis) => this.known.counts[a.id];
		if (!found.length) return;
		const best = found.reduce((a, b) => (count(b) >= count(a) ? b : a));
		const isSure = found.every((a) => lemma(a) === lemma(best) || count(a) * SURE <= count(best));
		return isSure ? found.filter((a) => lemma(a) === lemma(best)) : undefined;
	}

	private kind({ lemma, group }: Token): Kind | undefined {
		const pos = this.ix.posOf(lemma);
		if (startsUpper(lemma) || pos & (NEG | ABBR)) return pos & CONJ ? "other" : undefined;
		if (PLAIN.has(lemma)) return "plain";
		if (pos & NUM) return "number";
		if (isKept(lemma) || group !== undefined) return "kept";
		if (pos === VERB) return "verb";
		if (pos === SUBST || pos === (SUBST | ADJ)) return "noun";
		if (pos === ADJ) return "adjective";
		if (pos & PRON) return "pronoun";
		if (pos & PREP) return "before";
		if (pos & POSTP) return "after";
		if (pos & (SUBST | ADJ | VERB)) return;
		return pos === ADV ? "adverb" : "other";
	}
}

/** parts cuts a sentence where a clause can start. */
function parts(t: Token[]): [number, number][] {
	const isSure = (x: Token) => x.kind === "not" || (x.isVerb && !x.is(F.INF1) && x.finite !== undefined);
	const out: [number, number][] = [];
	let from = 0;
	for (let end = 1; end <= t.length; end++) {
		if (end < t.length && t[end].gap !== ", ") continue;
		for (let i = from + 1; i < end; i++) {
			const isJoint = JOINTS.has(t[i].key) || (t[i].key.endsWith("kä") && t[i].kind === "not");
			if (isJoint && t.slice(from, i).some(isSure) && t.slice(i, end).some(isSure)) {
				out.push([from, i]);
				from = i;
			}
		}
		out.push([from, end]);
		from = end;
	}
	return out;
}

/** clauses cuts a sentence into clauses, each with one finite verb. */
export function clauses(t: Token[]): Clause[] | undefined {
	const link = (x?: Token) => {
		if (!x) return 0;
		if (["että", "ettei", "etteivät", "etten"].includes(x.key)) return THAT;
		return ASKING.has(x.key) || ["mikä", "kuka", "kumpi"].includes(x.lemma) || x.clitic === "ko" ? ASK : 0;
	};
	const all = parts(t);
	const out: Clause[] = [];
	for (const [i, [from, to]] of all.entries()) {
		const c = clause(t, from, to, link(all[i + 1] && t[all[i + 1][0]]));
		if (!c) return;
		// "Kissa söi ja nukkui" has one subject.
		const last = out[out.length - 1] as Clause | undefined;
		if (last?.hasSubject && last.person === c.person && JOINTS.has(t[from].key)) {
			c.hasSubject = true;
			for (const a of c.acts) a.takes |= SUBJECT;
		}
		out.push(c);
	}
	return out.length > 1 || !WHEN.has(t[0].key) ? out : undefined;
}

/** Found is what the words around a verb are. */
interface Found {
	/** noms are the nominatives: where, and if in the plural. */
	noms: [number, boolean][];
	isTotal: boolean;
	isPartial: boolean;
	with: number;
	/** joined is where the second of "kissa ja koira" is. */
	joined: number | undefined;
	isUnsure: boolean;
	isUnsuited: boolean;
}

/** Head is the verb that tells the person of a clause, and its form. */
interface Head {
	at: number;
	form: number;
	person: number;
}

function headOf(t: Token[], from: number, to: number, not: number): Head | undefined {
	const verbs: number[] = [];
	for (let i = not < 0 ? from : not + 1; i < to; i++) if (t[i].isVerb) verbs.push(i);
	if (not >= 0) {
		const [at] = verbs;
		if (at === undefined) return;
		const form = [F.IMP_2SG, F.COND_3SG].find((f) => t[at].is(f)) ?? t[at].participle(F.PCP_PAST_ACT);
		return form === undefined ? undefined : { at, form, person: NOT[t[not].key] };
	}
	const command = (i: number) => [F.IMP_2SG, F.IMP_2PL].find((f) => t[i].is(f));
	const all = verbs.filter((i) => t[i].finite !== undefined);
	const sure = all.filter((i) => !t[i].is(F.INF1));
	if (sure.length > 1) return;
	const at = sure[0] ?? all[0] ?? verbs.find((i) => command(i) !== undefined);
	if (at === undefined || (!all.length && at !== from)) return;
	const form = t[at].finite ?? command(at)!;
	return { at, form, person: form };
}

const PRONOUNS = ["minä", "sinä", "", "me", "te", ""];
/** SECOND are the forms of a second verb, and what the first verb then takes. */
const SECOND = [
	[F.INF1, DO],
	[F.INF3_ILL, TO_DO],
	[F.INF3_ELA, FROM_DOING],
	[F.INF3_INE, DOING],
];

function clause(t: Token[], from: number, to: number, link: number): Clause | undefined {
	const places = Array.from({ length: to - from }, (_, i) => from + i);
	const not = places.find((i) => t[i].kind === "not") ?? -1;
	const start = headOf(t, from, to, not);
	if (!start) return;
	let { at: head, form } = start;
	const person = personOf(start.person);
	let isPlain = t[head].kind === "plain";
	const isBeing = t[head].lemma === "olla";
	let verbs = places.filter((i) => i !== head && t[i].isVerb);
	let isDone = false;
	const participle = isBeing ? verbs.find((i) => i > head) : undefined;
	if (participle !== undefined) {
		const f = t[participle].participle(F.PCP_PAST_ACT) ?? t[participle].participle(F.PCP_PAST_PASS);
		if (f !== undefined) {
			verbs = verbs.filter((i) => i !== participle);
			[head, form, isPlain, isDone] = [participle, f, t[participle].kind === "plain", true];
		}
	}
	const isPassive = person === 6 || formOf(form) === F.PCP_PAST_PASS;
	const isCommand = !isDone && not < 0 && [F.IMP_2SG, F.IMP_2PL].includes(formOf(form));
	const isThird = !isPassive && !isCommand && (person === 2 || person === 5);
	const isNeeded = NEEDED.has(t[head].lemma);

	// A second verb, as in "alkoi sataa" and "meni nukkumaan".
	let second: Act | undefined;
	if (verbs.length) {
		const [at] = verbs;
		const how = SECOND.find(([f]) => t[at].is(f));
		if (!how || verbs.length > 1 || at < head) return;
		second = { at, tag: how[0], takes: how[1] };
	}
	const isOnly = isBeing && !isDone;
	const x = around(t, from, to, isOnly && !second, not >= 0);
	x.isUnsuited ||=
		// "On helppo tehdä" is said with a few words only.
		(isOnly && !!second && [DO, TO_DO].includes(second.takes)) ||
		// "On yhteydessä taloon" is said with a few words only.
		(isOnly && (x.with & (INTO | FROM | OFF | BECOMING)) !== 0) ||
		// "Pöydällä ei ole kissaa", not "kissa".
		(not >= 0 && t[head].lemma === "olla" && x.noms.length === 1 && x.noms[0][0] > head) ||
		t.slice(from, to).some((w) => STUCK.has(w.key));
	const objects = bit(F.GEN_SG, F.ACC_SG, F.NOM_PL) | PAR;
	if (second && !isNeeded && t.slice(head + 1, second.at).some((w) => w.has(objects))) x.isUnsure = true;

	const hasSubject = isThird && !isNeeded && takeSubject(x, person === 5, head, t);
	if (isThird && isNeeded) x.isTotal ||= x.noms.length > 0;
	if (!isThird) {
		if (!isPassive && !isCommand) {
			if (person === undefined) return;
			x.noms = x.noms.filter((n) => t[n[0]].key !== PRONOUNS[person]);
			x.isUnsure ||= x.noms.some((n) => !n[1]);
		}
		x.isUnsure ||= x.noms.length > 1;
		x.isTotal ||= x.noms.length > 0;
	}

	const voice = isPassive ? PASSIVE : isCommand ? COMMAND : !isThird ? PERSON : hasSubject ? SUBJECT : 0;
	const object = (x.isTotal ? TOTAL : 0) | (x.isPartial ? PARTIAL : 0);
	const rest = object | x.with | link | (object | link ? 0 : ALONE);
	const acts: Act[] = [];
	if (!isPlain) acts.push({ at: head, tag: form, takes: voice | (second?.takes ?? rest) });
	// Who does it is told by the first verb.
	if (second && t[second.at].kind === "verb") {
		acts.push({ ...second, takes: rest | (isNeeded ? 0 : voice & (SUBJECT | PASSIVE | PERSON)) });
	}
	return {
		acts,
		isUnsure: x.isUnsure,
		isUnsuited: x.isUnsuited || (isNeeded && !second) || (isThird && !isNeeded && !hasSubject && !isPlain),
		person: person ?? 2,
		hasSubject,
	};
}

/** takeSubject takes the first of the nominatives that agrees with the verb, and tells if there is one. */
function takeSubject(x: Found, isPlural: boolean, head: number, t: Token[]): boolean {
	const agreeing = x.noms.findIndex((n) => n[1] === isPlural);
	const own = agreeing < 0 && isPlural && x.noms.length ? 0 : agreeing;
	x.isUnsuited ||=
		// "Peipot on heimo" is about their name.
		(!isPlural && x.noms.length > 1 && x.noms[0][1]) ||
		// "Kaikki kissa juoksivat".
		(isPlural && x.joined === undefined && x.noms.length > 0 && x.noms.every((n) => !n[1])) ||
		// "Kissa ja koira juoksee".
		(!isPlural && x.joined !== undefined && x.joined < head) ||
		// "Tutki kaikki talot" has lost its subject.
		(head === 0 && !t[0].clitic);
	x.noms = x.noms.filter((_, i) => i !== own);
	x.isUnsure ||= x.noms.some((n) => !n[1]) || x.noms.length > 1;
	x.isTotal ||= x.noms.length > 0;
	return own >= 0;
}

/** around reads the words of a clause that are not verbs. isBeing is true if the clause has only "olla". */
function around(t: Token[], from: number, to: number, isBeing: boolean, isNot: boolean): Found {
	const x: Found = { noms: [], isTotal: false, isPartial: false, with: 0, joined: undefined, isUnsure: false, isUnsuited: false };
	let [isBefore, isLike, isCounted, isMany] = [false, false, false, false];
	let last: Token | undefined;
	let lastAt = 0;
	for (let i = from; i < to; i++) {
		const w = t[i];
		const next = i + 1 < to ? t[i + 1] : undefined;
		if (w.kind === "before") isBefore = !!next?.cases;
		isLike ||= w.key === "kuin";
		isMany ||= MANY.has(w.key);
		if (!w.cases || w.isVerb || w.goesWith(next)) continue;
		// "kaksi taloa" is one thing.
		const wasCounted = isCounted;
		isCounted = w.kind === "number" && w.has(bit(F.NOM_SG)) && !!next?.has(bit(F.PAR_SG));
		if (wasCounted && w.has(bit(F.PAR_SG))) continue;
		if (isMany && w.has(PAR)) {
			isMany = false;
			// "paljon taloa" needs a word such as "vesi".
			x.isUnsuited ||= w.has(bit(F.PAR_SG));
			x.isUnsure = true;
			continue;
		}
		const nominal = next?.gap === " " && next.cases ? next : undefined;
		const wasBefore = isBefore;
		isBefore = false;
		if ((wasBefore && !w.has(GEN)) || next?.kind === "after") continue;
		if (isLike) {
			isLike = false;
			x.isUnsuited ||= (w.has(bit(F.GEN_SG)) && !nominal) || (isBeing && w.has(bit(F.PAR_SG)));
			continue;
		}
		if (w.kind === "kept" && w.group !== undefined && !w.has(NOM)) continue;
		// "insinööri Matti" is one person, and few words do so.
		const isNamed = w.has(NOM) && !!nominal?.has(NOM) && nominal.kind !== "pronoun";
		if (isNamed || (nominal && w.cases & nominal.cases & ~GEN)) x.isUnsuited = true;
		// The second of "kissa ja koira" is as the first.
		const isJoined = !!last?.has(w.cases) && t.slice(lastAt + 1, i).some((w) => ["ja", "tai", "sekä"].includes(w.key));
		if (w.has(GEN) && isOne(w.cases)) {
			// "jonka mies osti" and "jonka mies nukkui".
			if (nominal?.has(NOM | PAR | GEN)) x.isUnsure ||= ["joka", "mikä"].includes(w.lemma);
			else if (nominal || !w.has(bit(F.GEN_SG))) x.isUnsure = true;
			else x.isTotal = true;
			continue;
		}
		if (!isOne(w.cases)) {
			x.isUnsure = true;
			continue;
		}
		[last, lastAt] = [w, i];
		if (isJoined) {
			if (w.has(NOM)) x.joined = i;
			continue;
		}
		if (w.has(NOM)) x.noms.push([i, w.has(bit(F.NOM_PL))]);
		x.isTotal ||= w.has(ACC);
		if (w.has(PAR)) {
			x.isPartial = true;
			// "Talo on vettä" but not "Vesi on taloa".
			x.isUnsuited ||= isBeing && w.has(bit(F.PAR_SG)) && (!isNot || w.kind === "adjective") && w.kind !== "pronoun";
		}
		for (const [cases, how] of COMPLEMENT_CASES) if (w.has(cases)) x.with |= how;
	}
	return x;
}
