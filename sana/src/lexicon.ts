/**
 * Builds the word index from the word lists: entries.bin, postings.bin and the
 * two transducers.
 */

import fs from "node:fs";
import { Reader } from "../../engine/src/data.ts";
import { each, spans, type Span } from "./each.ts";
import {
	ABBR, ADJ, ADV, CONJ, F, GRADE_MAY_STAY, INTERJ, KOTUS, NEG, NUM, PLURAL_ONLY, POSTP, PREP, PRON, SUBST, SURU, VERB, YSO, comparative, compare,
	entryForms, fullForms, harmony, indexOf, isBack, negations, openDict, plainForms, spec, superlative, type Entry as Inflected, type Index, type Spec,
} from "./engine.ts";
import { build as transducer } from "./fst.ts";
import { bare, type Concept } from "./concepts.ts";
import { Writer, digest, parsed, read, share, write, type Shared } from "./files.ts";
import { Senses, save as saveSenses } from "./senses.ts";
import type { Swedish } from "./swedish.ts";
import { bytes, distinct, group, lines, norm, order, partition, pieces, runes, sorted, sum, trim } from "./text.ts";

interface Entry {
	lemma: string;
	pos: number;
	homonym: number;
	specs: Spec[];
	labels: number;
	source: number;
}

const LABELS = ["vanh.", "vanhahk.", "murt.", "ark.", "sl.", "harv.", "run."];
const SOURCES = ["wikt", "vks", "sms", "suru", "yso"];
const CLASSES: Record<string, number> = {
	substantiivi: SUBST,
	adjektiivi: ADJ,
	verbi: VERB,
	adverbi: ADV,
	interjektio: INTERJ,
	pronomini: PRON,
	numeraali: NUM,
	konjunktio: CONJ,
	alistuskonjunktio: CONJ,
	rinnastuskonjunktio: CONJ,
	prepositio: PREP,
	postpositio: POSTP,
	lyhenne: ABBR,
	kieltoverbi: NEG,
};
/** The type of a compound, and of one whose first part inflects too. */
const COMPOUND = 50;
const AGREEING = 51;

const posOf = (s: string) => pieces(s, /\P{Alphabetic}+/u).reduce((pos, w) => pos | (CLASSES[w] ?? 0), 0);

const none = () => [spec(), spec(), spec()];
const alone = (s: Spec) => [s, spec(), spec()];

/** brackets takes them off, if s has both. */
function brackets(s: string): [string, boolean] {
	const isIn = /^\(.*\)$/.test(s);
	return [trim(isIn ? s.slice(1, -1) : s), isIn];
}

/** specOf reads a type such as "10", "(5*B)", "mon. 38" or "1*(F)". */
function specOf(s: string): Spec | undefined {
	const [all, isRare] = brackets(trim(s));
	const isPlural = all.startsWith("mon.");
	const [, tn, grade = ""] = all.slice(isPlural ? 4 : 0).match(/^([^*]*)\*?(.*)$/)!;
	const [av, mayStay] = brackets(trim(grade));
	if (!/^[A-M]?$/.test(av) || !/^\d+$/.test(trim(tn)) || Number(tn) > 255) return;
	return spec(Number(tn), av, Number(isRare) + (mayStay && av ? GRADE_MAY_STAY : 0) + (isPlural ? PLURAL_ONLY : 0));
}

function specsOf(s: string): Spec[] | undefined {
	const SPECIAL = 98;
	if (!s) return none();
	if (!/\d/.test(s)) return alone(spec(SPECIAL));
	const all = s.split(",").map(specOf);
	return all.length <= 3 && all.every((x) => x) ? [...(all as Spec[]), ...none()].slice(0, 3) : undefined;
}

/** parse reads tab separated lines and counts the fields it can't. */
function parse(src: string): [Entry[], number] {
	let bad = 0;
	const out: Entry[] = [];
	for (const [i, line] of lines(src.replace(/^\ufeff+/, "")).entries()) {
		const [lemma = "", homonym = "", pos = "", types = "", extra = ""] = line.split("\t").map(trim);
		if (!lemma || (i === 0 && lemma === "Hakusana")) continue;
		const of = (names: string[]) =>
			extra
				.split(",")
				.map((t) => names.indexOf(trim(t)))
				.filter((i) => i >= 0);
		const specs = specsOf(types);
		bad += Number(posOf(pos) === 0 && pos !== "") + Number(!specs);
		out.push({
			lemma,
			pos: posOf(pos),
			homonym: /^\d+$/.test(homonym) && Number(homonym) < 256 ? Number(homonym) : 0,
			specs: specs ?? none(),
			labels: of(LABELS).reduce((all, i) => all | (1 << i), 0),
			source: (of(SOURCES)[0] ?? KOTUS - 1) + 1,
		});
	}
	return [out, bad];
}

/** MENDED are types the word list has wrong or lacks. */
const MENDED = new Map<string, Spec>([
	["halveksunta", spec(9, "J")],
	["huuhdonta", spec(9, "J")],
	["hyväksyntä", spec(9, "J")],
	["väheksyntä", spec(9, "J")],
	["nivonta", spec(9, "J")],
	["hilsehtiä", spec(61, "F")],
	["kyse", spec(48)],
	["työkokeilija", spec(12)],
	["shinto", spec(1)],
	["elkeet", spec(48, "L")],
	["farmarit", spec(6)],
	["ikenet", spec(32, "D")],
	["kuteet", spec(48, "F")],
	["portaat", spec(41, "K")],
	["pukimet", spec(33, "D")],
	["ravit", spec(5)],
	["rohtimet", spec(33, "F")],
	["ryntäät", spec(41, "J")],
	["uutimet", spec(33, "F")],
	["veljekset", spec(39)],
	["vetimet", spec(33, "F")],
]);

/** INEN is the type of "mielinen". */
const INEN = spec(38);
/** ENDS are the types of compounds that end in no entry of the word list. */
const ENDS: [string, Spec][] = [
	["inen", INEN],
	["markkanen", INEN],
	["yliset", INEN],
	["isuus", spec(40)],
	["isyys", spec(40)],
	["vuotias", spec(41)],
	["raamattu", spec(1, "C")],
	["säädäntö", spec(1, "J")],
	["pirkko", spec(1, "A")],
	["pursu", spec(1)],
	["suhta", spec(10, "F")],
	["sälpä", spec(10, "E")],
	["liitäjä", spec(10)],
];

function mend(e: Entry): Entry {
	const right = MENDED.get(e.lemma);
	return right ? { ...e, specs: alone(right) } : e;
}

const isPrefix = (lemma: string) => /[-\u2010\u2011]$/.test(lemma);

/** Row is how an entry inflects: from cut on by specs, and before it by front. */
type Row = Omit<Inflected, "lemma">;

const row = (cut: number, specs: Spec[], front = spec()): Row => ({ cut, specs, front });

function isSameClass(pos: number, head: number): boolean {
	const NOMINAL = SUBST | ADJ | NUM | PRON;
	return pos === 0 || head === 0 || (pos & head & VERB) !== 0 || ((pos & NOMINAL) !== 0 && (head & NOMINAL) !== 0);
}

/** NO_START is what compounds don't start with, though it is a word: "parsakaali" is no "par" + "sakaali". */
const NO_START = "en et ken par rauhanen ta toi".split(" ");
/** NO_END is what they don't end in: "koululainen" is no "koulu" + "lainen". */
const NO_END = "inen ellinen eminen iminen ininen lainen läinen tainen asana hissukka ismi kat taivot ula".split(" ");

type Typed = Map<string, Entry[]>;
type Passes = (front: string) => boolean;

/** cuts gives the places where a word can be cut, after at least so many letters. */
function* cuts(w: string, least: number): Generator<[number, string, string]> {
	for (let i = least; i < w.length; i++) yield [i, w.slice(0, i), w.slice(i)];
}

/** Words is what compounds are taken apart with. */
class Words {
	/** The words of Kotus with a type of their own, those of the others, and the plurals of the first, which "eduskuntavaalit" ends in. */
	private kotus: Typed = new Map();
	private extra: Typed = new Map();
	private plurals: Typed = new Map();
	/** The lemmas of Kotus that can start a compound. */
	private first = new Set<string>();
	/** "Kielinen" and other ends of words that are no entries. */
	private nens = new Set<string>();
	/** The digests of the forms of the words of Kotus, in order. */
	private forms: Float64Array;

	constructor(entries: Entry[], forms: Float64Array) {
		this.forms = forms;
		for (const e of entries) {
			const { lemma, source, specs } = e;
			const { tn } = specs[0];
			if (tn !== 0 && tn !== COMPOUND && tn !== AGREEING && tn < 99 && runes(lemma) > 1) {
				group(source === KOTUS ? this.kotus : this.extra, lemma, e);
				const plural = source === KOTUS && tn < 50 ? plainForms(lemma, specs[0]).first(F.NOM_PL) : undefined;
				if (plural !== undefined) group(this.plurals, plural, e);
			}
			if (source === KOTUS && e.pos !== VERB && e.pos !== INTERJ) this.first.add(norm(lemma).replace(/-+$/, ""));
		}
		const own = entries.filter((e) => e.source === KOTUS);
		this.nens = new Set(own.flatMap((e) => e.lemma.slice(this.nen(e) ?? Infinity) || []));
	}

	/** isKnown is true of the words and forms of Kotus. */
	private isKnown(w: string): boolean {
		return isAmong(this.forms, norm(w).replace(/-+$/, ""));
	}

	/**
	 * isStart is true if a compound can start with w: a lemma, a genitive,
	 * "ihmis" of "ihminen", or "haukkuma", "haukkuja" or "haukkumis" of "haukkua".
	 */
	private isStart(w: string): boolean {
		w = norm(w).replace(/-+$/, "");
		if (NO_START.includes(w)) return false;
		if (this.first.has(w) || (w.endsWith("n") && this.isKnown(w))) return true;
		if (w.endsWith("s") && this.first.has(`${w.slice(0, -1)}nen`)) return true;
		const verb = w.match(/^(.*)(?:m[aä]|j[aä]|mis)$/s)?.[1];
		return verb !== undefined && (this.isKnown(`${verb}man`) || this.isKnown(`${verb}män`));
	}

	/** isStarts is true if w is a start of a compound and one more, such as "pakohuone". */
	private isStarts(w: string): boolean {
		for (const [, front, rest] of cuts(w, 3)) {
			if (runes(rest) > 2 && this.isStart(front) && (this.isStart(rest) || this.isStarts(rest))) return true;
		}
		return false;
	}

	/** nen finds where "mielinen" starts in "ahdasmielinen", which is no word of its own but made of one. */
	private nen({ lemma, source }: Entry): number | undefined {
		if (!lemma.endsWith("inen")) return;
		const isMade = (w: string) => ["", "i", "en"].some((end) => this.isKnown(w + end));
		const isEnd = (w: string) => (source === KOTUS ? runes(w) > 5 && isMade(w.slice(0, -4)) : this.nens.has(w));
		for (const [cut, front, end] of cuts(lemma, 3)) {
			if (end.length > 4 && isEnd(end) && (this.isStart(front) || this.isStarts(front))) return cut;
		}
	}

	/** find finds the longest word that ends a compound, after one that passes. */
	private find(e: Entry, among: Typed, least: number, passes: Passes): Row | undefined {
		for (const [cut, front, head] of cuts(e.lemma, least)) {
			const h = among.get(head)?.find((h) => isSameClass(e.pos, h.pos));
			if (!h || NO_START.includes(front) || NO_END.includes(head) || !passes(front)) continue;
			const own = e.specs[0].tn === AGREEING ? (this.kotus.get(front) ?? this.plurals.get(front)) : undefined;
			return row(cut, h.specs, own?.[0].specs[0]);
		}
	}

	/** strict finds the word that ends a compound of known words. */
	strict(e: Entry): Row | undefined {
		const of = (among: Typed) =>
			this.find(e, among, 3, (f) => this.first.has(norm(f))) ??
			this.find(e, among, 3, (f) => this.isStart(f)) ??
			this.find(e, among, 3, (f) => this.isStarts(f));
		const found = of(this.kotus) ?? of(this.plurals);
		if (found) return found;
		const cut = this.nen(e);
		return cut === undefined ? undefined : row(cut, alone(INEN));
	}

	/** resolve finds the word that ends a compound, which it inflects as. */
	resolve(e: Entry): Row | undefined {
		const known: Passes = (f) => e.source === KOTUS || this.isKnown(f);
		const loose = (among: Typed) =>
			this.find(e, among, 1, (f) => this.isStart(f)) ??
			// "C-kasetti" is no "C-k" + "asetti".
			this.find(e, among, 3, (f) => !f.includes("-") && known(f)) ??
			this.find(e, among, 1, known);
		const found = this.strict(e) ?? loose(this.kotus) ?? loose(this.plurals) ?? this.find(e, this.extra, 1, (f) => this.isKnown(f));
		const end = found ? undefined : ENDS.find(([end]) => e.lemma.endsWith(end));
		return end ? row(0, alone(end[1])) : found;
	}

	/**
	 * end finds where the end of a word with a type of its own starts, if that
	 * takes other vowels than the whole would: "kirje" of "ilmakirje". The words
	 * of Kotus with a type are no compounds: "prosentti" is not "pro" + "sentti".
	 */
	end(e: Entry): Row | undefined {
		const { tn } = e.specs[0];
		if (e.source === KOTUS || tn < 1 || tn >= 50 || !isBack(e.lemma)) return;
		const found = this.strict(e);
		return found && found.specs[0].tn === tn && !harmony(e.lemma.slice(found.cut)) ? found : undefined;
	}
}

/** isAmong is true if the digests, which are in order, have that of w. */
function isAmong(digests: Float64Array, w: string): boolean {
	const d = digest(w);
	return digests[partition(digests.length, (i) => digests[i] < d)] === d;
}

/** Source is the entries, in parts, and the digests of the forms that tell compounds. */
interface Source {
	entries: Entry[];
	known: Float64Array;
	parts: Span[];
}

type Resolved = Row & { isCompound?: boolean };

/** inflector gives how entries inflect, and then their forms. */
function inflector({ entries, known }: Source) {
	const words = new Words(entries, known);
	const lemmas = new Set(entries.map((e) => norm(e.lemma)));
	const isOwn = (f: string) => lemmas.has(norm(f));

	const rowOf = (e: Entry): Resolved => {
		const inflects = e.pos === 0 || (e.pos & (SUBST | ADJ | VERB | PRON | NUM)) !== 0;
		if (![0, COMPOUND, AGREEING].includes(e.specs[0].tn) || !inflects || isPrefix(e.lemma)) {
			return words.end(e) ?? row(0, isPrefix(e.lemma) ? none() : e.specs);
		}
		const found = words.resolve(e);
		return { ...(found ?? row(0, none())), isCompound: found !== undefined };
	};
	const formsOf = ({ lemma, pos }: Entry, r: Row): string[] => {
		if (isPrefix(lemma)) return [];
		const whole = { lemma, ...r };
		const out = [lemma, ...(r.front.tn ? entryForms(whole) : fullForms(whole)).all()];
		if (pos & NEG) out.push(...negations(lemma));
		const c = pos & ADJ || lemma === "usea" ? compare(entryForms(whole), whole) : undefined;
		if (!c) return out;
		const made = [
			...c.better.filter((s) => !isOwn(s)).flatMap((s) => comparative(s).texts),
			...c.best.filter((s) => !isOwn(s)).flatMap((s) => superlative(s).texts),
			...[...c.adverb, ...c.more, ...c.most],
		];
		return [...out, ...made.filter((f) => !isOwn(f))];
	};
	return (e: Entry): [Resolved, string[]] => {
		const r = rowOf(e);
		return [r, formsOf(e, r)];
	};
}

/** formDigests gives those of the forms of a part of the entries. */
export function formDigests(source: Source) {
	const inflect = inflector(source);
	return (i: number): Float64Array =>
		distinct([Float64Array.from(source.entries.slice(...source.parts[i]).flatMap((e) => inflect(e)[1].map((f) => digest(norm(f)))))]);
}

/** Inflecting splits the forms by their starts: starts[i] is where those of list i + 1 begin. */
interface Inflecting extends Source {
	starts: string[];
}

/** formsInLists gives the rows of a part of the entries, and their forms with the entries in lists. */
export function formsInLists(source: Inflecting) {
	const inflect = inflector(source);
	const { entries, parts, starts } = source;
	return (i: number): [Resolved[], Shared[]] => {
		const out = Array.from({ length: starts.length + 1 }, () => new Writer());
		const rows = entries.slice(...parts[i]).map((e, k) => {
			const [r, forms] = inflect(e);
			for (const f of new Set(forms.map(norm))) {
				const w = out[partition(starts.length, (i) => order(starts[i], f) <= 0)];
				w.str(f);
				w.num(parts[i][0] + k);
			}
			return r;
		});
		return [rows, out.map((w) => share(w.done()))];
	};
}

/** ordered gives the forms of a list in order, each with its entries. lists has what each part has of it. */
export function ordered(lists: Shared[][]) {
	return (i: number): [string[], number[][]] => {
		const by = new Map<string, number[]>();
		for (const part of lists) {
			const r = new Reader(new Uint8Array(part[i]));
			while (r.at < r.b.length) group(by, r.str(), r.num());
		}
		const keys = sorted(by);
		return [keys.map((x) => x[0]), keys.map((x) => x[1])];
	};
}

/** kotusForms gives the digests of the forms of the words of Kotus, which come first. Those of words that are no compounds help to take apart those that are. */
async function kotusForms(entries: Entry[]): Promise<Float64Array> {
	const own = entries.slice(0, partition(entries.length, (i) => entries[i].source === KOTUS));
	const parts = spans(own.length);
	let known: Float64Array = new Float64Array();
	for (const _ of ["alone", "compounds"]) {
		const all = distinct(await each(import.meta.url, formDigests, { entries: own, known, parts }, parts.length));
		known = new Float64Array(share(new Uint8Array(all.buffer)));
	}
	return known;
}

/** Built is what the index is made of. */
interface Built {
	rows: Resolved[];
	forms: [string[], number[][]][];
}

async function analyse(entries: Entry[], known: Float64Array): Promise<Built> {
	const parts = spans(entries.length);
	const lemmas = entries.map((e) => norm(e.lemma)).sort(order);
	const starts = parts.slice(1).map(([at]) => lemmas[at]);
	const all = await each(import.meta.url, formsInLists, { entries, known, parts, starts }, parts.length);
	const lists = all.map((x) => x[1]);
	return { rows: all.flatMap((x) => x[0]), forms: await each(import.meta.url, ordered, lists, starts.length + 1) };
}

export async function build(files: string[], dir: string): Promise<void> {
	const src = files.map((f) => fs.readFileSync(f, "utf8").replace(/\n?$/, "\n")).join("");
	const [parts, bad] = parse(src);
	const all = parts.map(mend);
	const known = await kotusForms(all);
	const entries = all.filter((e) => e.source === KOTUS || !isAmong(known, norm(e.lemma)));
	fs.mkdirSync(dir, { recursive: true });
	console.log(`${bad} odd fields, ${all.length - entries.length} extra words dropped as forms of Kotus words`);
	await save(entries, known, dir);
}

/** kept gives the entries of an index as the word lists had them. */
function kept(ix: Index): Entry[] {
	return Array.from(ix.all(), ([, { lemma, pos, homonym, specs, labels, source, cut, front }]) => {
		const own = cut > 0 ? alone(spec(front.tn ? AGREEING : COMPOUND)) : specs;
		return mend({ lemma, pos, homonym, specs: own, labels, source });
	});
}

/** inflect builds the index anew from its own entries, to go by changed tables. */
export async function inflect(dir: string): Promise<void> {
	const entries = kept(indexOf(openDict(dir)));
	await save(entries, await kotusForms(entries), dir);
}

/** told gives the words that the dictionary of Swedish and YSO tell of, each with its source. */
function* told(dir: string): Generator<[string, number]> {
	for (const { words } of parsed<Swedish>(read(`${dir}/sv.jsonl`))) for (const w of words) yield [w, SURU];
	for (const { name } of parsed<Concept>(read(`${dir}/yso.jsonl`))) yield [bare(name), YSO];
}

/**
 * extend adds the words of those files that the index lacks and that are made
 * of words it has. They go last, so that the others keep their numbers.
 */
export async function extend(dir: string): Promise<void> {
	const ix = indexOf(openDict(dir));
	const entries = kept(ix);
	const known = await kotusForms(entries);
	const words = new Words(entries, known);
	const added = new Map<string, Entry>();
	for (const [lemma, source] of told(dir)) {
		if (added.has(lemma) || !/^[a-zåäöšž]+(-[a-zåäöšž]+)*$/.test(lemma) || ix.lookupAll(lemma).length) continue;
		const e = { lemma, pos: source === YSO ? SUBST : 0, homonym: 0, specs: alone(spec(COMPOUND)), labels: 0, source };
		const found = words.strict(e);
		if (!found) continue;
		const head = ix.byLemma(lemma.slice(found.cut)).map((id) => ix.rec(id)).find((r) => r.source === KOTUS);
		// YSO has plurals of common words too, such as "lääkäriromaanit".
		if (source === YSO && !head) continue;
		added.set(lemma, { ...e, pos: e.pos || head?.pos || (lemma.endsWith("inen") ? ADJ : SUBST) });
	}
	const senses = Array.from(Senses.open(dir).all(), ([, ws]) => ws);
	await save([...entries, ...added.values()], known, dir);
	saveSenses([...senses, ...Array.from(added, () => [])], dir);
	console.log(`${added.size} words added`);
}

async function save(entries: Entry[], known: Float64Array, dir: string): Promise<void> {
	const lemmas = new Map<string, number>();
	for (const [id, { lemma }] of entries.entries()) if (!isPrefix(lemma) && !lemmas.has(norm(lemma))) lemmas.set(norm(lemma), id);
	write(`${dir}/lemmas.fst`, transducer(sorted(lemmas)));
	const { rows, forms } = await analyse(entries, known);
	const postings = new Writer();
	postings.bytes(Uint8Array.of(0));
	let shared = 0;
	write(`${dir}/forms.fst`, transducer(places(forms, postings, () => shared++)));
	write(`${dir}/postings.bin`, postings.done());
	write(`${dir}/entries.bin`, laidOut(entries, rows));
	const [found, not] = [true, false].map((is) => rows.filter((r) => r.isCompound === is).length);
	const n = sum(forms.map((x) => x[0].length));
	console.log(`${entries.length} entries (${found} compounds resolved, ${not} unresolved), ${n} forms (${shared} ambiguous)`);
}

/** places gives the number of the entry of each form. Those of many entries say where the numbers are. */
function* places(forms: Built["forms"], postings: Writer, isShared: () => void): Generator<[string, number]> {
	const MOST = 255;
	for (const [keys, all] of forms) {
		for (const [i, form] of keys.entries()) {
			const ids = all[i].slice(0, MOST);
			if (ids.length === 1) {
				yield [form, 2 * ids[0] + 1];
				continue;
			}
			isShared();
			yield [form, 2 * postings.at];
			postings.bytes(Uint8Array.of(ids.length));
			for (const id of ids) postings.u32(id);
		}
	}
}

/** laidOut is entries.bin. */
function laidOut(entries: Entry[], rows: Row[]): Buffer {
	const w = new Writer();
	w.u32(entries.length);
	const at = w.reserve(entries.length);
	const start = w.at;
	entries.forEach((e, i) => {
		const { cut, specs, front } = rows[i];
		w.put(at + 4 * i, w.at - start);
		w.u16(bytes(e.lemma));
		w.bytes(Buffer.from(e.lemma));
		w.u16(e.pos);
		const types = [...specs, front].flatMap((s) => [s.tn, s.av ? s.av.charCodeAt(0) : 0, s.flags]);
		w.bytes(Uint8Array.from([e.homonym, bytes(e.lemma.slice(0, cut)), ...types, e.labels, e.source]));
	});
	return w.done();
}
