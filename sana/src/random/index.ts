/**
 * Lays out random.bin for engine::random: the words, names and sentences to
 * draw from. A sentence is one of the examples whose words are left out, and
 * any word that fits in the same form can take their places.
 */

import { PARLIAMENT, TATOEBA, WIKIPEDIA, kindOf, plain } from "../browse.ts";
import { each, spans, type Span } from "../each.ts";
import { ADJ, ADV, CASES, F, INTERJ, Index, KOTUS, NUM, PRON, SUBST, VERB, caseOf, formOf, spec, type Dict } from "../engine.ts";
import { Examples, type Rows } from "../examples.ts";
import { Digest, Writer, text, written } from "../files.ts";
import { isGrim, isWhole, mix } from "../game/draw.ts";
import { KNOWN } from "../game/pools.ts";
import { sections } from "../names.ts";
import { group, lines, lowerFirst, norm, range, runes, startsUpper, sum, unique, upperFirst, words } from "../text.ts";
import { ALONE, COMMAND, Lexis, PARTIAL, PASSIVE, PERSON, SUBJECT, TOTAL, clauses, isKept, type Known, type Token } from "./parse.ts";

/** OTHER_NAMES are names in the examples that are not Finnish. */
const OTHER_NAMES = ["tom", "mary", "john", "bob", "bill", "jack", "ann", "jim"];
/** A sentence has words that are at least this many times in the examples. */
const COMMON = 60;
/** So many of the names are known to all. */
export const KNOWN_NAMES = 200;
/** USES is how many times a verb must be in the examples to learn its use. */
const USES = 30;
/** SENTENCES is the most there are of each length. */
const SENTENCES = 12_000;

/** What follows is as in engine/src/random.rs: the kinds of parts a sentence has. */
const TEXT = 0;
const NOUN = 1;
const ADJECTIVE = 2;
const ACT = 3;
const MANNER = 4;
const NAME = 5;
const GROUP = 6;
/** TAKES is how many things a verb can have or be, each told by a bit. */
const TAKES = 19;
/** COMPLEMENTS are the bits of what some verbs always have. Those that a verb must have are told again, moved by MUST. */
const COMPLEMENTS = 0xfff << 3;
const MUST = 16;
/** SUFFIXES and CLITICS are named in the parts by their places here. */
const SUFFIXES = ["", "ni", "si", "nsa", "mme", "nne"];
const CLITICS = ["", "kin", "kaan", "ko", "han", "pa"];
/** The classes of entries, and then those of names. */
const ENTRIES = [SUBST, ADJ, VERB, ADV, PRON, NUM, INTERJ];
export const NAMES = ["mies", "nainen", "sukunimi", "kunta"];
/** LENGTHS are how many words a short, a middling and a long sentence have. */
const LENGTHS = [
	[3, 5],
	[6, 8],
	[9, 16],
];
/** The places of the lists, after those that each class has for its known words and for the rare ones. */
const AFTER = 2 * (ENTRIES.length + NAMES.length);
const NOUNS = AFTER;
const ADJECTIVES = AFTER + 1;
const VERBS = AFTER + 2;
/** Takes tell what each verb can have with it. */
const VERB_TAKES = AFTER + 3;
const MANNERS = AFTER + 4;
/** Names hold their forms from NOM_SG to ABE_SG. */
const FORMS_OF_NAMES = AFTER + 5;
const GROUPS = AFTER + 6;
const OF_LENGTH = AFTER + 7;

/** suits is true if a verb that takes something can be where it has needs. */
export function suits(takes: number, needs: number): boolean {
	return !(needs & ~takes) && !((takes >> MUST) & COMPLEMENTS & ~needs);
}

export function groups(): string[][] {
	return lines(text("groups"))
		.filter((l) => !l.startsWith("#"))
		.map((l) => l.split(" "));
}

/** typeOf gives the inflection type of a name and its gradation, or none if its ending does not tell. */
function typeOf(name: string): [number, string] | undefined {
	const [z, y, x] = Array.from(name).reverse();
	const isVowel = (c: string) => "aeiouyäöå".includes(c);
	if (x === undefined || z === "s") return;
	if (name.endsWith("nen")) return [38, ""];
	if (!isVowel(z)) return [5, ""];
	const tn = { a: 10, ä: 10, i: 5, e: 8 }[z] ?? 1;
	const grade = { k: "A", p: "B", t: "C" }[y];
	if (grade && x === y) return [tn, grade];
	if ((grade && x !== "s") || (isVowel(y) && /[ieuy]/.test(z))) return;
	return [tn, ""];
}

/** formsOf gives the forms of a name from NOM_SG to ABE_SG, if they can be told. */
function formsOf(ix: Index, name: string): string[] | undefined {
	const type = typeOf(name);
	if (!type) return;
	const all = ix.plainForms(name, spec(...type));
	const out = range(CASES).map((i) => all.first(F.NOM_SG + i));
	return out.every((s) => s !== undefined) ? out.map(upperFirst) : undefined;
}

/** Use counts how a verb is used. */
export interface Use {
	n: number;
	has: number[];
}

export const noUse = (): Use => ({ n: 0, has: Array(TAKES).fill(0) });

const BITS = range(TAKES).map((i) => 1 << i);

/**
 * takesOf tells what a verb can have with it: what it often does. What it
 * nearly always has is there again, moved by MUST.
 */
export function takesOf({ n, has }: Use): number {
	const part = (bits: number) => Math.floor((sum(has.filter((_, i) => (bits >> i) & 1)) * 100) / n);
	const object = part(TOTAL | PARTIAL);
	const least = (bit: number) => {
		if (bit & (TOTAL | PARTIAL) && object < 40) return 101;
		if (bit & (PARTIAL | PERSON | PASSIVE | COMMAND)) return 0;
		// "Rakastaa" has only partial ones.
		if (bit === TOTAL) return Math.floor(object / 4);
		return bit === ALONE ? 35 : bit === SUBJECT ? 25 : 15;
	};
	const often = BITS.filter((bit, i) => has[i] >= 3 && part(bit) >= least(bit));
	const always = BITS.filter((bit) => bit & COMPLEMENTS && part(bit) >= 50);
	return sum(often) + sum(always) * 2 ** MUST;
}

/** proper counts how many times each word is written small and as a name, in any place but the first of a sentence. */
export function proper({ ex, parts }: { ex: Rows; parts: Span[] }) {
	const all = new Examples(ex);
	return (i: number): Map<string, number[]> => {
		const out = new Map<string, number[]>();
		for (const { text } of all.all(...parts[i])) {
			for (const [from, to] of words(text).slice(1)) {
				const w = text.slice(from, to);
				const key = norm(w);
				let n = out.get(key);
				if (!n) out.set(key, (n = [0, 0]));
				n[Number(startsUpper(w))]++;
			}
		}
		return out;
	};
}

/** Entry is a word of today: its first entry, its classes and how many times it is in the examples. */
interface Entry {
	id: number;
	lemma: string;
	pos: number;
	n: number;
}

/** entriesOf gives the words of today that suit all, each once. */
function entriesOf(ix: Index, counts: Uint32Array): Entry[] {
	const out: Entry[] = [];
	for (const [id, { lemma, source, labels }] of ix.all()) {
		const isSmall = /^(?!-)[\p{Lowercase}-]+$/u.test(lemma) && runes(lemma) > 1;
		if (!isSmall || source !== KOTUS || labels || isGrim(lemma) || out[out.length - 1]?.lemma === lemma) continue;
		out.push({ id, lemma, pos: ix.posOf(lemma), n: Math.max(0, ...ix.byLemma(lemma).map((id) => counts[id])) });
	}
	return out;
}

/** inflects is true of a word that has every case. */
function inflects(ix: Index, id: number): boolean {
	const all = ix.allForms(id);
	const hasAll = [F.GEN_SG, F.PAR_SG, F.ILL_SG, F.GEN_PL].every((f) => all.first(f) !== undefined);
	return hasAll && all.first(F.NOM_SG) !== all.first(F.NOM_PL);
}

/** PEOPLE are parts of words for groups of people, whom chance could insult. */
const PEOPLE = new RegExp(
	(
		"lainen läinen maalai juutal muslim romaani arab somali romani kristitty hindu neekeri lesbo homo vammai pakolai maahanmuut " +
		"alkuasuk intiaan eskimo katoli buddh islam profeet jumal jeesus kristus paavi piisp saamel ortodok luteril uskov invalid " +
		"protestant pakan alkuperäiskans mongol osman kurd tataar serb slaav britti kasakka"
	).replaceAll(" ", "|"),
);

const OTHER_MANNERS =
	"varmasti erityisesti todennäköisesti ilmeisesti mahdollisesti yleisesti tavallisesti luultavasti pahasti vahvasti " +
	"valitettavasti toivottavasti jatkuvasti lopullisesti nykyisesti todellisesti alkuperäisesti merkittävästi huomattavasti " +
	"selvästi vastaavasti kohtalaisesti suhteellisesti satunnaisesti vuotuisesti oletettavasti nähtävästi käytännöllisesti " +
	"ehdottomasti täydellisesti osittaisesti ihmeellisesti useasti tiettävästi monesti";

/** isManner is true of an adverb that tells how something is done, and not how sure or common it is. */
function isManner(w: string): boolean {
	return w.endsWith("sti") && !OTHER_MANNERS.split(" ").includes(w);
}

const TIMES = ["sekunti", "minuutti", "tunti", "päivä", "viikko", "kuukausi", "vuosi", "vuosikymmen", "vuosisata"];

/** isGrouped is true if the others of a group stand in this form too: "viikolla" is not used as "vuonna" is. */
function isGrouped(t: Token): boolean {
	return t.group !== undefined && (!TIMES.includes(t.lemma) || t.tags.every((t) => [F.PAR_SG, F.PAR_PL].includes(formOf(t))));
}

/** Made is a sentence to fill: how many words it has, and its parts. */
interface Made {
	words: number;
	body: Uint8Array;
	key: bigint;
}

function kindOfSlot(t: Token, next?: Token): number {
	if (t.kind === "noun") return NOUN;
	if (t.kind === "adjective") return ADJECTIVE;
	if (t.kind === "name") return NAME;
	if (t.kind === "verb") return ACT;
	if (isGrouped(t)) return GROUP;
	return t.kind === "adverb" && isManner(t.key) && next?.kind !== "adjective" ? MANNER : TEXT;
}

/** make turns a sentence into one to fill, if every verb in it is used as it often is. */
function make(lexis: Lexis, takes: Map<string, number>, text: string): Made | undefined {
	const t = lexis.tokens(text);
	const all = t && clauses(t);
	if (!all) return;
	if (all.some((c) => c.isUnsuited || (c.isUnsure && c.acts.length))) return;
	const acts = new Map(all.flatMap((c) => c.acts).map((a) => [a.at, a]));
	for (const a of acts.values()) {
		const known = takes.get(t[a.at].lemma);
		if (known === undefined || !suits(known, a.takes)) return;
	}
	const w = new Writer();
	let literal = "";
	let [parts, open, slots] = [0, 0, 0];
	const put = () => {
		w.num(TEXT);
		w.str(literal);
		literal = "";
		parts++;
	};
	for (const [i, x] of t.entries()) {
		literal += x.gap;
		const kind = kindOfSlot(x, t[i + 1]);
		if (kind === TEXT) {
			literal += i === 0 ? lowerFirst(x.text) : x.text;
			continue;
		}
		const act = acts.get(i);
		if (kind === ACT && !act) return;
		if (literal) put();
		w.num(kind);
		if (kind === GROUP) w.num(x.group!);
		if (kind === ACT) w.num(act!.takes);
		const tags = kind === ACT ? [act!.tag] : kind === MANNER ? [] : x.tags;
		w.nums(tags.flatMap((t) => [formOf(t), caseOf(t)]));
		w.num(SUFFIXES.indexOf(x.possessive) + 8 * CLITICS.indexOf(x.clitic));
		parts++;
		slots++;
		if (kind !== GROUP) open++;
	}
	literal += text.slice(-1);
	put();
	if (open < 2 || slots * 3 < t.length) return;
	const body = written((b) => {
		b.num(parts);
		b.bytes(w.done());
	});
	return { words: t.length, body: Uint8Array.from(body), key: new Digest().add(body).value };
}

/** Lists writes each list in its place. */
class Lists {
	readonly w = new Writer();

	constructor() {
		this.w.reserve(OF_LENGTH + LENGTHS.length);
	}

	numbers(place: number, v: number[]): void {
		if (!v.length) throw new Error("nothing to draw from");
		this.w.mark(4 * place);
		this.w.u32(v.length);
		for (const n of v) this.w.u32(n);
	}

	items(place: number, v: Uint8Array[]): void {
		this.w.mark(4 * place);
		this.w.u32(v.length);
		const at = this.w.reserve(v.length);
		v.forEach((b, i) => {
			this.w.mark(at + 4 * i);
			this.w.bytes(b);
		});
	}

	strings(place: number, v: string[]): void {
		this.items(
			place,
			v.map((s) => written((w) => w.str(s))),
		);
	}
}

/** Source is what the sentences are made from. */
interface Source {
	dict: Dict;
	ex: Rows;
	parts: Span[];
	known: Known;
}

/** learn counts how each verb is used in some of the examples. */
export function learn({ dict, ex, parts, known }: Source) {
	const [lexis, all] = [new Lexis(new Index(dict), known), new Examples(ex)];
	return (i: number): Map<string, Use> => {
		const uses = new Map<string, Use>();
		for (const x of all.all(...parts[i])) {
			const t = lexis.tokens(plain(x.text));
			if (!t) continue;
			for (const a of (clauses(t) ?? []).flatMap((c) => (c.isUnsure || c.isUnsuited ? [] : c.acts))) {
				const { lemma } = t[a.at];
				let u = uses.get(lemma);
				if (!u) uses.set(lemma, (u = noUse()));
				u.n++;
				for (let b = 0; b < TAKES; b++) if ((a.takes >> b) & 1) u.has[b]++;
			}
		}
		return uses;
	};
}

/** fill makes sentences to fill of some of the examples. */
export function fill({ dict, ex, parts, known, takes }: Source & { takes: Map<string, number> }) {
	const [lexis, all] = [new Lexis(new Index(dict), known), new Examples(ex)];
	return (i: number): Made[] =>
		[...all.all(...parts[i])].flatMap((x) => {
			if (![WIKIPEDIA, TATOEBA, PARLIAMENT].includes(kindOf(x))) return [];
			const text = plain(x.text);
			return (isWhole(text, 12, 140) && make(lexis, takes, text)) || [];
		});
}

async function usesOf(source: Source): Promise<Map<string, Use>> {
	const uses = new Map<string, Use>();
	for (const [lemma, u] of (await each(import.meta.url, learn, source, source.parts.length)).flatMap((m) => [...m])) {
		const all = uses.get(lemma) ?? noUse();
		uses.set(lemma, { n: all.n + u.n, has: all.has.map((n, i) => n + u.has[i]) });
	}
	return uses;
}

/** sentences makes those to fill, in a mixed order and none twice. */
async function sentences(source: Source, takes: Map<string, number>): Promise<Made[]> {
	const made = (await each(import.meta.url, fill, { ...source, takes }, source.parts.length)).flat();
	const by = new Map(made.map((m) => [mix(m.key), m]));
	return [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1]);
}

/** classes writes the words and names to draw alone. */
function classes(out: Lists, entries: Entry[], names: Map<string, string[]>): void {
	ENTRIES.forEach((pos, c) => {
		const of = (isKnown: boolean) => entries.filter((e) => e.pos & pos && e.n >= KNOWN === isKnown).map((e) => e.id);
		out.numbers(2 * c, of(true));
		out.numbers(2 * c + 1, of(false));
	});
	NAMES.forEach((name, i) => {
		const all = names.get(name)!;
		const known = name === "kunta" ? all.length : KNOWN_NAMES;
		out.strings(2 * (ENTRIES.length + i), all.slice(0, known));
		out.strings(2 * (ENTRIES.length + i) + 1, all.slice(known));
	});
}

/** cased tells which cases each form of a name can be. */
function cased(names: string[][]): Map<string, number[]> {
	const out = new Map<string, number[]>();
	for (const forms of names) forms.forEach((s, i) => group(out, norm(s), F.NOM_SG + i));
	for (const [s, cases] of out) out.set(s, unique(cases));
	return out;
}

/** idsOf gives the entries of the words of a group. */
function idsOf(ix: Index, words: string[]): number[] {
	const { pos } = ix.rec(ix.byLemma(words[0])[0]);
	return words.flatMap((w) => ix.byLemma(w).find((id) => ix.rec(id).pos === pos) ?? []);
}

export async function random(dict: Dict, ix: Index, ex: Examples, counts: Uint32Array): Promise<Buffer> {
	const parts = spans(ex.n);
	const entries = entriesOf(ix, counts);
	const out = new Lists();
	const listed = new Map(sections());
	classes(out, entries, listed);

	const first = ["mies", "nainen"].flatMap((c) => listed.get(c)!.slice(0, KNOWN_NAMES)).filter((n) => !n.includes("-"));
	const names = first.flatMap((n) => [formsOf(ix, norm(n)) ?? []]).filter((v) => v.length);
	const some = groups();
	out.items(
		FORMS_OF_NAMES,
		names.map((f) => written((w) => w.strs(f))),
	);
	out.items(
		GROUPS,
		some.map((g) => written((w) => w.nums(idsOf(ix, g)))),
	);

	const seen = new Map<string, number[]>();
	for (const [w, n] of (await each(import.meta.url, proper, { ex: ex.bare, parts }, parts.length)).flatMap((m) => [...m])) {
		const all = seen.get(w) ?? [0, 0];
		seen.set(w, [all[0] + n[0], all[1] + n[1]]);
	}
	const known: Known = {
		counts,
		names: cased([...names, ...OTHER_NAMES.flatMap((n) => [formsOf(ix, n) ?? []])]),
		groups: new Map(some.flatMap((g, i) => g.map((w) => [w, i]))),
		proper: new Set([...seen].filter(([, [small, big]]) => big > small).map((x) => x[0])),
	};
	// "Italia" is a language too, but mostly a country.
	const isNamed = (id: number) => {
		const all = ix.allForms(id);
		const forms = range(CASES).map((i) => seen.get(all.first(F.NOM_SG + i) ?? "") ?? [0, 0]);
		return sum(forms.map((n) => n[1])) * 2 > sum(forms.map((n) => n[0]));
	};
	const isFree = ({ id, lemma }: Entry) =>
		!PEOPLE.test(lemma) && !isNamed(id) && !known.groups.has(lemma) && inflects(ix, id) && !isKept(lemma);
	const common = (pos: number) => entries.filter((e) => e.pos === pos && e.n >= COMMON);
	const free = (pos: number) =>
		common(pos)
			.filter(isFree)
			.map((e) => e.id);
	out.numbers(NOUNS, free(SUBST));
	out.numbers(ADJECTIVES, free(ADJ));
	out.strings(
		MANNERS,
		common(ADV)
			.map((e) => e.lemma)
			.filter(isManner),
	);

	const source = { dict, ex: ex.bare, parts, known };
	const uses = await usesOf(source);
	const verbs = common(VERB).filter((e) => (uses.get(e.lemma)?.n ?? 0) >= USES);
	const takes = new Map(verbs.map((e) => [e.lemma, takesOf(uses.get(e.lemma)!)]));
	out.numbers(
		VERBS,
		verbs.map((e) => e.id),
	);
	out.numbers(VERB_TAKES, [...takes.values()]);
	const made = await sentences(source, takes);
	LENGTHS.forEach(([least, most], i) => {
		const fit = made.filter((m) => m.words >= least && m.words <= most).slice(0, SENTENCES);
		out.items(
			OF_LENGTH + i,
			fit.map((m) => m.body),
		);
	});
	return out.w.done();
}
