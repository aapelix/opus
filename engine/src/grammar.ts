/** Finds mistakes in how words go together: commas, capitals, persons, endings and compounds. It says nothing of what it is not sure of. */

import phraseRows from "../text/phrases.txt" with { type: "text" };
import type { Analysis, Index } from "./dict.ts";
import { LANDS } from "./edit.ts";
import { ABBR, ADJ, ADV, CONJ, F, INTERJ, NEG, NUM, POSTP, PREP, PRON, SUBST, VERB, formOf, isCommand, isFinite, isParticiple, isPast, isPresent, personOf, spell, tagOf } from "./morph.ts";
import { COMMON, isGlued, type Issue, type Kind } from "./spell.ts";
import { afterFirst, hasUpper, lowerFirst, matchCase, norm, startsUpper, strip, unique, upperFirst, words } from "./text.ts";
import type { Words } from "./words.ts";

/** Token is a word of a sentence, and what is between it and the one before. */
interface Token {
	start: number;
	end: number;
	text: string;
	/** key is what to look it up by: nothing, if it is a part of something else, such as a link. */
	key: string;
	gap: string;
	/** readings are what it can be a form of: nothing, if it is a name. */
	readings: Analysis[];
}

interface Sentence {
	tokens: Token[];
	/** isStart is true of the first of a line, and isLast of the last. */
	isStart: boolean;
	isLast: boolean;
	/** tail is what is after the last word. */
	tail: string;
}

const PHRASES = new Map(phraseRows.trim().split("\n").map((row) => row.split(": ") as [string, string]));
const LONGEST_PHRASE = 3;

const NOT = ["en", "et", "ei", "emme", "ette", "eivät"];
/** HAS_NOT leaves "kosken" and "kosket" out, as they are of "koski" too. */
const HAS_NOT = /^(?:ett|jott|ell|mutt|vaikk|kosk(?!e[nt]$))?(en|et|ei|emme|ette|eivät)(?:kä|kö|hän|pä|köhän|kään)?$/;
const PASSIVE = 6;
const PERSONS = ["minä", "sinä", "hän", "me", "te", "he"];
const OWNERS: Record<string, string> = { minun: "ni", sinun: "si", hänen: "nsa", meidän: "mme", teidän: "nne", heidän: "nsa" };

const WEEK = ["maanantai", "tiistai", "keskiviikko", "torstai", "perjantai", "lauantai", "sunnuntai"];
const MONTHS = ["tammi", "helmi", "maalis", "huhti", "touko", "kesä", "heinä", "elo", "syys", "loka", "marras", "joulu"].map((m) => `${m}kuu`);
const PEOPLES = "suomalainen ruotsalainen venäläinen virolainen saksalainen ranskalainen englantilainen espanjalainen italialainen norjalainen tanskalainen puolalainen kiinalainen japanilainen turkkilainen unkarilainen kreikkalainen amerikkalainen eurooppalainen".split(" ");
const SMALL = new Set([...WEEK, ...MONTHS, ...PEOPLES]);
/** DOTTED are short for something and end in a full stop. */
const DOTTED = "esim jne ym yms ks vrt tms jms huom eaa ekr jkr".split(" ");

/** OF are the cases of a word that tells what the one before it is of or called, and COMMON_COMPOUND is the weight of those that are not rare. */
const OF = [F.ELA_SG, F.ELA_PL, F.ABL_SG, F.ABL_PL];
const COMMON_COMPOUND = 5;
/** WHERE are cases that tell what many are, or where. */
const WHERE = [F.PAR_PL, F.INE_SG, F.ADE_SG];
/** AMOUNTS are words that tell how much there is of what follows. */
const AMOUNTS = ["osa", "joukko", "lyhenne", "pari", "määrä", "sarja", "ryhmä", "pala", "lasi", "kuppi", "kilo", "litra", "metri", "päivä", "viikko", "vuosi"];
const NUMERALS = ["kaksi", "kolme", "neljä", "viisi", "seitsemän", "kahdeksan", "yhdeksän", "kymmenen", "sata", "monta"];

/** SUBS start a subordinate clause. */
const SUBS = "että jotta koska vaikka kun jos kunnes mikäli".split(" ");
const SUBS_NOT = /^(ett|jott|ell)(en|et|ei|emme|ette|eivät)$/;
const JOINS = ["ja", "tai", "sekä", "vai", "eikä", "mutta", "vaan", "eli", "sillä", "kuin", "että", "kuten"];
/** EVERY are words after which "joka" is "every". */
const EVERY = ["päivä", "ilta", "aamu", "yö", "viikko", "kuukausi", "vuosi", "kesä", "talvi", "syksy", "kevät", "kerta", "paikka", "puoli", "ikinen", "toinen", "kolmas", "neljäs", "viides", "tapaus", "tunti", "minuutti", "suunta", "maa", "hetki", "ainoa"];
/** ASKING are verbs that a question can be the object of, and ASKS start one. */
const ASKING = ["tietää", "kysyä", "ihmetellä", "miettiä", "kertoa", "selvittää", "ymmärtää", "muistaa", "pohtia"];
const ASKS = ["miten", "miksi", "milloin", "missä", "kuka", "kuinka", "mitä"];

/** LEADS are words that a clause can go on after without a comma, as "vain jos" and "heti kun", and LEADS_THAT those before "että". */
const LEADS = new Set(
	(
		"niin siten samalla silloin silloinkin kerta kerran jälkeen vasta juuri heti aikaan aina varsinkin mukaa etenkin vain ennen sitten nyt aikaa " +
		"anna lähtien esimerkiksi myös lisäksi vastaavasti entä entäs erityisesti ainakin edes yleensä joskus muassa eritoten kiitos asti saakka " +
		"paitsi sijaan aivan ikään no mitä tiedä ties sikäli"
	).split(" "),
);
const LEADS_THAT = ["niin", "ilman", "paitsi", "muassa", "sijaan"];
/** NEAR are postpositions that take a possessive suffix. */
const NEAR = ["kanssa", "mielestä", "luona", "vieressä", "edessä", "takana", "puolesta", "kohdalla"];
/** LAINEN ends a word that starts with one of LAINEN_FRONTS: "minkälainen". */
const LAINEN = /^lai(nen|sen|set|sia|sissa|sessa|sella|sena|sten|siin|seen)$/;
const LAINEN_FRONTS = ["minkä", "jonkin", "monen", "kaiken", "saman", "tämän", "sen", "eri", "kahden"];
const AFTER_YEAR = /^luvu(n|lla|lta|lle|illa|ille|ilta)$/;
const AFTER_NUMBER = /^(vuotia(s|an|at|ita|sta|alla|alle)|vuotis\p{L}+|prosentti(nen|sen|sta|set|sia))$/u;
/** SHORT is an abbreviation in capitals with an ending. */
const SHORT = /^(\p{Lu}{2,})(n|t|ssa|ssä|sta|stä|lla|llä|lta|ltä|lle|hun|hyn|ta|tä|ksi)$/u;
/** MORE is true of a comparative. */
const MORE = /(mpi|mpaa|mpää|mman|mmän|mmat|mmät|mpia|mpiä|mmin)$/;
const BULLET = /[-–—•*·\d]/u;
/** TITLE is how long a line above others may be to be a title, which needs no full stop. */
const TITLE = 60;
const PAUSE = /[^\p{White_Space}]/u;

const isFlat = (gap: string) => /^[ \u00a0]+$/.test(gap);
const isVerbal = (tag: number) => isFinite(formOf(tag)) || isCommand(formOf(tag));

export function grammar(ix: Index, names: Words, text: string): Issue[] {
	return new Grammar(ix, names, text).find();
}

class Grammar {
	private ix: Index;
	private names: Words;
	private text: string;
	private out: Issue[] = [];

	constructor(ix: Index, names: Words, text: string) {
		this.ix = ix;
		this.names = names;
		this.text = text;
	}

	find(): Issue[] {
		for (const s of this.sentences()) {
			this.first(s);
			this.last(s);
			this.asked(s);
			this.commas(s.tokens);
			this.opening(s.tokens);
			s.tokens.forEach((_, i) => {
				this.phrase(s.tokens, i);
				this.small(s.tokens, i);
				this.short(s.tokens[i]);
				this.pair(s.tokens, i);
			});
		}
		return this.out;
	}

	private add(kind: Kind, start: number, end: number, ...fixes: string[]): void {
		this.out.push({ start, end, kind, fixes: unique(fixes) });
	}

	/** sentences takes the text apart. */
	private *sentences(): Generator<Sentence> {
		const { text } = this;
		for (const { 0: line, index: from } of text.matchAll(/[^\n]+/g)) {
			let tokens: Token[] = [];
			let [end, isStart] = [0, true];
			for (const [a, b] of words(line)) {
				const [gap, word] = [line.slice(end, a), line.slice(a, b)];
				const last = tokens.at(-1);
				const isNew = last && isBreak(last, gap, word);
				if (isNew) {
					yield { tokens, isStart, tail: gap, isLast: false };
					[tokens, isStart] = [[], false];
				}
				const isPart = isGlued(line, a, b);
				const isName = startsUpper(word) && tokens.length > 0;
				const readings = isPart || isName ? [] : this.ix.analyse(word);
				tokens.push({ start: from + a, end: from + b, text: word, key: isPart ? "" : norm(word), gap, readings });
				end = b;
			}
			if (tokens.length) yield { tokens, isStart, tail: line.slice(end), isLast: true };
		}
	}

	private lemmaIs(t: Token | undefined, any: { includes(s: string): boolean }): boolean {
		return !!t && t.readings.some((r) => any.includes(this.ix.rec(r.id).lemma));
	}

	private pos(r: Analysis): number {
		return this.ix.rec(r.id).pos;
	}

	/** isSaid is true of a word that is more likely a finite verb than not. */
	private isSaid(t: Token): boolean {
		if (HAS_NOT.test(t.key)) return true;
		const weigh = (all: Analysis[]) => Math.max(0, ...all.map((r) => 1 + this.names.weight(r.id)));
		const is = (r: Analysis) => r.tags.some((tag) => isFinite(formOf(tag)));
		const verbs = t.readings.filter((r) => is(r) && !r.tags.some((tag) => formOf(tag) === F.INF1));
		return verbs.length > 0 && weigh(verbs) >= 0.5 * weigh(t.readings.filter((r) => !is(r)));
	}

	/** isSure is true of a word that can only be a verb with a person. */
	private isSure(t: Token): boolean {
		return HAS_NOT.test(t.key) || (t.readings.length > 0 && t.readings.every((r) => r.tags.every((tag) => isFinite(formOf(tag)))));
	}

	/** first finds a sentence that starts small. */
	private first({ tokens, isStart, tail }: Sentence): void {
		const [t] = tokens;
		if (!/^[a-zåäö]{2}/.test(t.text) || hasUpper(t.text) || !t.key) return;
		if (isStart) {
			const line = this.text.lastIndexOf("\n", t.start) + 1;
			const above = this.text.slice(0, line).replace(/\n$/, "").split("\n").at(-1)!.trim();
			if (BULLET.test(this.text.slice(line, t.start)) || (above && !/[.!?…]["”»)]*$/.test(above))) return;
			if (tokens.length < 2 || !(tokens.some((x) => this.isSaid(x)) || /^["”»)]*[.!?]/.test(tail))) return;
		}
		this.add("start", t.start, t.end, upperFirst(t.text));
	}

	/** last finds a text that ends without a full stop. */
	private last({ tokens, isStart, isLast, tail }: Sentence): void {
		const t = tokens.at(-1)!;
		if (!isLast || tail.trim() || tokens.length < 2 || !tokens.some((x) => this.isSure(x))) return;
		if (tokens.every((x) => !hasUpper(x.text) || x.text === x.text.toUpperCase()) && hasUpper(tokens[0].text)) return;
		const line = this.text.lastIndexOf("\n", tokens[0].start) + 1;
		if (isStart && BULLET.test(this.text.slice(line, tokens[0].start))) return;
		const rest = this.text.slice(t.end);
		const isTitle = isStart && t.end - line < TITLE && !!rest.trim();
		if (t.key.length > 1 && !isTitle && /^[^\S\n]*(\n[^\S\n]*(\n|$)|$)/.test(rest)) this.add("end", t.start, t.end, `${t.text}.`);
	}

	/** asked finds a question that ends in a full stop. */
	private asked({ tokens, tail }: Sentence): void {
		const [t] = tokens;
		if (!/^\.(?![.\d])/.test(tail) || hasUpper(afterFirst(t.text)) || tokens.slice(1).some((x) => PAUSE.test(x.gap))) return;
		const isAsking = /^(en|et|ei|emme|ette|eivät)kö$/.test(t.key) || t.readings.some((r) => r.clitic === "ko" && this.pos(r) & VERB);
		const end = tokens.at(-1)!;
		const verbs = tokens.slice(1).filter((x) => this.isSure(x)).length;
		if (isAsking ? !verbs : t.key === "miksi" && verbs === 1) this.add("question", end.start, end.end + 1, `${end.text}?`);
	}

	/** commas finds clauses that lack a comma before them. */
	private commas(tokens: Token[]): void {
		for (let i = 1; i < tokens.length - 1; i++) {
			const [prev, t, next] = tokens.slice(i - 1, i + 2);
			if (!isFlat(t.gap) || JOINS.includes(prev.key) || !this.needsComma(tokens, i, prev, t, next)) continue;
			this.add("comma", prev.end, t.end, `, ${t.text}`);
		}
		tokens.forEach((t, i) => {
			if (i && t.gap === ", " && this.isListed(tokens, i)) this.add("pause", tokens[i - 1].end, t.end, ` ${t.text}`);
		});
	}

	/** isListed is true of the last "ja" of a list and a "kuin" that no clause follows, which take no comma before them. */
	private isListed(tokens: Token[], i: number): boolean {
		const isClause = (x: Token) => x.readings.some((r) => r.tags.some((tag) => isVerbal(tag) || formOf(tag) === F.INF1)) || HAS_NOT.test(x.key);
		if (tokens.length < i + 2 || tokens.slice(i).some((x) => isClause(x) || !x.key)) return false;
		const before = tokens.slice(0, i);
		if (tokens[i].key === "kuin") return !before.slice(1).some((x) => PAUSE.test(x.gap)) && (MORE.test(before.at(-1)!.key) || before.some((x) => this.lemmaIs(x, ["sama"])));
		const isOdd = (x: Token) => SUBS.includes(x.key) || SUBS_NOT.test(x.key) || ASKS.includes(x.key) || JOINS.includes(x.key) || this.lemmaIs(x, ["joka", "mikä"]);
		const from = before.findLastIndex((x) => PAUSE.test(x.gap));
		return ["ja", "tai", "sekä"].includes(tokens[i].key) && from > 0 && before[from].gap === ", " && i - from < 3 && tokens.length - i < 5 && !before.some(isOdd) && tokens.slice(i + 1).every((x) => isFlat(x.gap));
	}

	private needsComma(tokens: Token[], i: number, prev: Token, t: Token, next: Token): boolean {
		const isPause = (x: Token) => PAUSE.test(x.gap);
		const from = tokens.findLastIndex((x, j) => j <= i && isPause(x));
		const to = tokens.findIndex((x, j) => j > i && (isPause(x) || SUBS.includes(x.key) || this.lemmaIs(x, ["joka"])));
		const before = tokens.slice(Math.max(0, from), i);
		const after = tokens.slice(i + 1, to < 0 ? undefined : to);
		const isAfter = after.some((x) => this.isSaid(x));
		const isBefore = before.some((x) => this.isSaid(x));
		if (this.lemmaIs(t, ["joka"]) || ["jolloin", "jonne"].includes(t.key)) {
			const isNoun = !!prev.key && prev.readings.every((r) => this.pos(r) & (SUBST | ADJ));
			return isNoun && isAfter && !(t.key === "joka" && this.lemmaIs(next, EVERY));
		}
		const isNot = SUBS_NOT.test(t.key);
		if (t.key === "että" || isNot ? LEADS_THAT.includes(prev.key) : LEADS.has(prev.key)) return false;
		if (!isBefore || !(isAfter || isNot)) return false;
		if (t.key === "että") return !before.some((x) => x.key === "sekä");
		if (SUBS.includes(t.key) || t.key === "joten") return true;
		if (ASKS.includes(t.key)) return this.lemmaIs(prev, ASKING);
		if (t.key === "mutta") return true;
		if (t.key === "vaan") return before.some((x) => HAS_NOT.test(x.key));
		if (t.key === "sillä") return PERSONS.includes(next.key) || ["se", "ne", "siellä", "siinä", "tämä"].includes(next.key) || this.isNominative(next);
		if (t.key === "ja") return this.isNewSubject(next, after[1]) && !before.some((x) => SUBS.includes(x.key) || this.lemmaIs(x, ["joka"]));
		return false;
	}

	private isNominative(t: Token): boolean {
		return t.readings.length > 0 && t.readings.every((r) => r.tags.every((tag) => tag === F.NOM_SG || tag === F.NOM_PL));
	}

	/** isNewSubject is true of "hän tuli" after "ja". */
	private isNewSubject(who?: Token, verb?: Token): boolean {
		return !!who && !!verb && isFlat(verb.gap) && PERSONS.includes(who.key) && this.isSaid(verb) && this.agrees(verb, PERSONS.indexOf(who.key));
	}

	private agrees(verb: Token, person: number): boolean {
		const not = verb.key.match(HAS_NOT);
		return not ? not[1] === NOT[person] : verb.readings.some((r) => r.tags.some((tag) => personOf(formOf(tag)) === person));
	}

	/** opening finds a clause at the start that lacks a comma after it: "Kun tulin hän lähti". */
	private opening(tokens: Token[]): void {
		const [t] = tokens;
		if (![...SUBS, "ellei", "ellen"].includes(t.key) || tokens.slice(1).some((x) => PAUSE.test(x.gap))) return;
		const at = tokens.findIndex((x, i) => i > 1 && tokens.slice(1, i).some((y) => this.isSaid(y)) && (x.key === "niin" || this.isNewSubject(x, tokens[i + 1])));
		if (at < 0 || !tokens.slice(at + 1).some((x) => this.isSaid(x)) || JOINS.includes(tokens[at - 1].key) || LEADS.has(tokens[at - 1].key)) return;
		if (tokens.slice(1, at).some((x) => SUBS.includes(x.key))) return;
		this.add("comma", tokens[at - 1].end, tokens[at].end, `, ${tokens[at].text}`);
	}

	/** phrase finds words that are written apart or together by mistake, from a list. */
	private phrase(tokens: Token[], i: number): void {
		for (let n = LONGEST_PHRASE; n > 0; n--) {
			const all = tokens.slice(i, i + n);
			if (all.length < n || !all.slice(1).every((t) => t.gap === " ")) continue;
			const right = PHRASES.get(all.map((t) => t.key).join(" "));
			if (right) return this.add("words", all[0].start, all[n - 1].end, matchCase(all[0].text, right));
		}
	}

	/** small finds names of days, months, peoples and languages with a capital. */
	private small(tokens: Token[], i: number): void {
		const t = tokens[i];
		if (!i || !startsUpper(t.text) || hasUpper(afterFirst(t.text)) || /["“”»«'’]/.test(t.gap)) return;
		const [prev, next] = [tokens[i - 1], tokens[i + 1]];
		if ((i > 1 && startsUpper(prev.text)) || (next && startsUpper(next.text))) return;
		const known = t.key ? this.ix.analyse(t.text) : [];
		const isAll = (test: (lemma: string) => boolean) => known.length > 0 && known.every((r) => test(this.ix.rec(r.id).lemma));
		const isLand = isAll((l) => LANDS.includes(l.toLowerCase()));
		const isLanguage = isLand && isFlat(t.gap) && ((next?.gap === " " && /^kiel(i|en|tä|et|ellä|eksi|essä|estä|een)$/.test(next.key)) || (this.lemmaIs(prev, ["puhua"]) && known.some((r) => r.tags.includes(F.PAR_SG))));
		if (isAll((l) => SMALL.has(l)) || isLanguage) this.add("small", t.start, t.end, lowerFirst(t.text));
	}

	/** short finds "esim" without its full stop and "EUn" without its colon. */
	private short(t: Token): void {
		if (DOTTED.includes(t.key) && !hasUpper(afterFirst(t.text)) && this.text[t.end] !== ".") this.add("short", t.start, t.end, `${t.text}.`);
		const [, letters, end] = t.text.match(SHORT) ?? [];
		if (letters) this.add("short", t.start, t.end, `${letters}:${end}`);
	}

	/** pair finds what is wrong between a word and the one before it. */
	private pair(tokens: Token[], i: number): void {
		const t = tokens[i];
		const [, number] = t.gap.match(/(?<![\d.,:–-])(\d+) $/) ?? [];
		if (number && (AFTER_NUMBER.test(t.key) || (AFTER_YEAR.test(t.key) && number.endsWith("0")))) this.add("words", t.start - number.length - 1, t.end, `${number}-${t.text}`);
		const prev = tokens[i - 1];
		if (!prev || !isFlat(t.gap)) return;
		const before = tokens[i - 2];
		// In "Liisa ja minä menemme" the subject is more than the word before the verb.
		const isLinked = !!before && isFlat(prev.gap) && (["kuin", "kuten", "eli"].includes(before.key) || (["ja", "tai", "eikä", "sekä"].includes(before.key) && this.isSubject(tokens[i - 3])));
		this.person(prev, t, isLinked);
		this.negation(prev, t);
		// "Sekä isä että äiti" are many.
		const isAlone = !tokens.slice(0, i).some((x) => x.key === "sekä");
		if (isAlone && (i === 1 || PAUSE.test(prev.gap) || SUBS.includes(before.key))) this.number(prev, t, tokens.slice(i + 1));
		this.numeral(prev, t, before);
		this.owner(prev, t, tokens.slice(i + 1, i + 4));
		this.compound(prev, t, before);
	}

	/** person finds a verb in another person than its subject: "minä menee". */
	private person(who: Token, t: Token, isLinked: boolean): void {
		const person = PERSONS.indexOf(who.key);
		if (person < 0 || isLinked) return;
		const not = t.key.match(/^(en|et|ei|emme|ette|eivät)$/);
		if (not && not[1] !== NOT[person]) return this.add("person", t.start, t.end, NOT[person]);
		// "Me mennään" is how it is said, not written.
		if (person !== 3 && this.agrees(t, PASSIVE)) return;
		if (not || !t.readings.length || !t.readings.every((r) => r.tags.every(isVerbal) && !r.clitic) || this.agrees(t, person)) return;
		const fixes = t.readings.flatMap((r) =>
			r.tags.filter((tag) => isFinite(formOf(tag))).flatMap((tag) => this.ix.allForms(r.id).of(formOf(tag) - personOf(formOf(tag))! + person)),
		);
		if (fixes.length && !t.readings.some((r) => r.tags.some((tag) => isCommand(formOf(tag))))) this.add("person", t.start, t.end, ...fixes);
	}

	/** isSubject is true of a name, an unknown word and a nominative. */
	private isSubject(t?: Token): boolean {
		return !!t && (!t.readings.length || t.readings.some((r) => this.pos(r) & (SUBST | ADJ | PRON) && r.tags.some((tag) => tag === F.NOM_SG || tag === F.NOM_PL)));
	}

	/** number finds a verb in the singular after a plural, or the other way round: "lapset menee". */
	private number(who: Token, t: Token, [next, ...rest]: Token[]): void {
		if (!this.isNoun(who) || !t.readings.length || !this.isSure(t) || t.readings.some((r) => r.clitic)) return;
		const tags = who.readings.flatMap((r) => r.tags);
		const isMany = tags.every((tag) => tag === F.NOM_PL || tag === F.ACC_PL);
		if (!isMany && !tags.every((tag) => tag === F.NOM_SG)) return;
		const [is, should] = isMany ? [2, 5] : [5, 2];
		if (!t.readings.every((r) => r.tags.every((tag) => personOf(formOf(tag)) === is))) return;
		// "Kirjat pitää palauttaa", "pytonit on käärmeiden heimo" and "ovet on suljettu" are fine, but "lapset on koulussa" is not.
		const isWhere = !!next?.readings.length && next.readings.every((r) => r.tags.every((tag) => WHERE.includes(tag)));
		if (isMany && (this.lemmaIs(t, ["olla"]) ? !isWhere : [next, ...rest].some((x) => x?.readings.some((r) => r.tags.includes(F.INF1))))) return;
		this.add("person", t.start, t.end, ...t.readings.flatMap((r) => r.tags.flatMap((tag) => this.ix.allForms(r.id).of(formOf(tag) + should - is))));
	}

	/** negation finds a verb in a wrong form after "ei": "en menen". */
	private negation(not: Token, t: Token): void {
		const person = NOT.indexOf(not.key.match(HAS_NOT)?.[1] ?? "");
		if (person < 0 || !t.readings.length || !t.readings.every((r) => !r.clitic)) return;
		const tags = t.readings.flatMap((r) => r.tags.map((tag) => ({ id: r.id, tag, f: formOf(tag) })));
		const of = (id: number, tag: number) => this.ix.allForms(id).of(tag);
		const [one, many] = [F.PCP_PAST_ACT, tagOf(F.PCP_PAST_ACT, F.NOM_PL)];
		if (tags.every(({ f }) => isPresent(f) || isPast(f))) {
			const fixes = tags.flatMap(({ id, f }) => {
				if (f === F.PRES_PASS) return [strip(t.key, 2)];
				if (f === F.PAST_PASS) return of(id, F.PCP_PAST_PASS);
				return isPresent(f) ? of(id, F.IMP_2SG) : of(id, person < 3 ? one : many);
			});
			if (fixes.length) this.add("negation", t.start, t.end, ...fixes);
			return;
		}
		if (["emme", "eivät"].includes(NOT[person]) && tags.some(({ tag }) => tag === one) && !tags.some(({ tag }) => tag === many)) {
			this.add("negation", t.start, t.end, ...tags.flatMap(({ id }) => of(id, many)));
		}
	}

	/** isNoun is true of a word that can only be a noun without an ending of its own. */
	private isNoun(t: Token): boolean {
		// "Uusinta" is the newest one too, which the dictionary does not tell.
		return !/int[aä]$/.test(t.key) && t.readings.length > 0 && t.readings.every((r) => (this.pos(r) & (SUBST | ADJ | VERB | ADV | PRON | NUM | NEG | POSTP | PREP | CONJ | INTERJ | ABBR)) === SUBST && !r.possessive && !r.clitic);
	}

	/** numeral finds a noun that is not in the partitive after a number: "kolme kissat". */
	private numeral(number: Token, t: Token, before?: Token): void {
		if (!NUMERALS.includes(number.key) || !this.isNoun(t) || (before && ["kello", "klo"].includes(before.key))) return;
		const tags = t.readings.flatMap((r) => r.tags);
		if (!tags.every((tag) => [F.NOM_SG, F.NOM_PL, F.ACC_PL, F.ACC_SG].includes(tag))) return;
		this.add("ending", t.start, t.end, ...t.readings.flatMap((r) => this.ix.allForms(r.id).of(F.PAR_SG)));
	}

	/** owner finds a noun without a possessive suffix: "minun kirja". */
	private owner(who: Token, t: Token, rest: Token[]): void {
		const possessive = Object.hasOwn(OWNERS, who.key) ? OWNERS[who.key] : undefined;
		if (!possessive) return;
		if (NEAR.includes(t.key)) return this.add("owner", t.start, t.end, possessive === "nsa" ? `${t.key + t.key.at(-1)}n` : t.key + possessive);
		if (["meidän", "teidän"].includes(who.key) || !this.isNoun(t) || t.key.endsWith(possessive) || /([aeiouyäö])\1n$/.test(t.key)) return;
		// In "hänen lapsuuden kotinsa" and "hänen tyyliään koskeva" the word belongs to what follows.
		const isOfNext = (x: Token) => (!x.readings.length && /([aeiouyäö])\1n$/.test(x.key)) || x.readings.some((r) => r.possessive || r.tags.some((tag) => isParticiple(formOf(tag))));
		if (rest.some(isOfNext) || t.readings.some((r) => r.tags.some((tag) => tag === F.GEN_SG || tag === F.GEN_PL))) return;
		const fixes = t.readings.flatMap((r) => r.tags.flatMap((tag) => spell(this.ix.allForms(r.id), tag, t.key, { possessive, clitic: "" }) ?? []));
		if (fixes.length) this.add("owner", t.start, t.end, ...fixes);
	}

	/** isBase is true of a noun in its base form, also if it can be a verb that is less common, as "jää" can. */
	private isBase(t: Token): boolean {
		const [verbs, others] = [true, false].map((is) => t.readings.filter((r) => (this.pos(r) === VERB) === is));
		const weigh = (all: Analysis[]) => Math.max(0, ...all.map((r) => this.names.weight(r.id)));
		return this.isNoun({ ...t, readings: others }) && others.every((r) => r.tags.every((tag) => tag === F.NOM_SG)) && weigh(verbs) < weigh(others);
	}

	/** compound finds the parts of a word of the dictionary written apart: "jää kaappi". */
	private compound(a: Token, t: Token, before?: Token): void {
		if (hasUpper(t.text) || hasUpper(afterFirst(a.text)) || t.gap !== " ") return;
		if (LAINEN_FRONTS.includes(a.key) && LAINEN.test(t.key)) return this.add("words", a.start, t.end, a.text + t.text);
		if (!this.isNoun(t) || !(this.isNoun(a) || (before && this.isSure(before))) || !this.isBase(a)) return;
		// "Katto pellistä" and "osa kilpailuista" are fine.
		if (a.key === t.key || AMOUNTS.includes(a.key) || t.readings.some((r) => r.tags.some((tag) => OF.includes(tag)))) return;
		const ids = t.readings.flatMap((r) => this.ix.byLemma(a.key + norm(this.ix.rec(r.id).lemma)));
		if (ids.some((id) => this.names.weight(id) >= COMMON_COMPOUND)) this.add("words", a.start, t.end, a.text + t.text);
	}
}

/** isBreak is true if a gap ends a sentence. */
function isBreak(last: Token, gap: string, next: string): boolean {
	if (!/[.!?…]["”»')]*[^\S\n]+["“”»'(–-]*[^\S\n]*$/u.test(gap)) return false;
	const isShort = /^\./.test(gap) && (last.key.length < 2 || COMMON.has(last.key));
	if (startsUpper(next)) return !isShort;
	// "Nyk." is hardly the end of a sentence.
	return !isShort && !/\d|["”»'…)]|\.\./.test(gap) && (last.key.length > 4 || last.readings.length > 0);
}
