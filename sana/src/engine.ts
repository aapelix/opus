/** The word index and inflection of the engine, which sana/src/lib.rs hands over. */

import fs from "node:fs";
import { Reader, Writer, read, type Shared } from "./files.ts";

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

/** F has the number of each form, in the order of engine/src/morph.rs. */
export const F = Object.fromEntries(FORMS.map((name, i) => [name, i])) as Record<(typeof FORMS)[number], number>;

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

/** The sources of entries. */
export const KOTUS = 0;
export const WIKT = 1;

export const GRADE_MAY_STAY = 2;
export const PLURAL_ONLY = 4;

/** CASES is how many cases a noun has in the singular, before those of the plural. */
export const CASES = 12;

/** A tag is a form, and for a participle also the case it is in, over so many bits. */
const CASE_BITS = 7;
export const formOf = (tag: number) => tag & ((1 << CASE_BITS) - 1);
export const caseOf = (tag: number) => tag >> CASE_BITS;

const between = (from: keyof typeof F, to: keyof typeof F) => (f: number) => f >= F[from] && f <= F[to];
export const isFinite = between("PRES_1SG", "COND_PASS");
export const isPast = between("PAST_1SG", "PAST_PASS");
export const isPotential = between("POT_1SG", "POT_PASS");
export const isCommand = between("IMP_2SG", "IMP_PASS");
export const isParticiple = between("PCP_PRES_ACT", "PCP_NEG");
const isPersonal = between("PRES_1SG", "POT_PASS");

/** personOf is the place of a verb form in its row: 0 for "minä" to 5 for "he" and 6 for the passive. */
export function personOf(f: number): number | undefined {
	return isPersonal(f) ? (f - F.PRES_1SG) % 7 : undefined;
}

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

/** Rec is an entry of the dictionary. */
export interface Rec extends Entry {
	pos: number;
	homonym: number;
	labels: number;
	source: number;
}

export function isVerb(e: Entry): boolean {
	return e.specs.some((s) => s.tn >= 52 && s.tn <= 78);
}

/** Forms are the forms of a word, each a tag and a text. */
export class Forms {
	tags: number[] = [];
	texts: string[] = [];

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
}

/** Analysis is an entry a word is a form of, and which forms. */
export interface Analysis {
	id: number;
	possessive: string;
	clitic: string;
	tags: number[];
}

export interface Part {
	surface: string;
	lemma: string;
}

/** Comparison holds the comparative and superlative of an adjective and the adverbs made of all three degrees. */
export interface Comparison {
	better: string[];
	best: string[];
	adverb: string[];
	more: string[];
	most: string[];
}

export const MODULE = new URL("../../dist/sana.wasm", import.meta.url);
/** So many answers to each question are kept. */
const KEPT = 1 << 17;

const readTag = (r: Reader) => r.num() | (r.num() << CASE_BITS);
const readNums = (r: Reader) => r.nums();
const readStrs = (r: Reader) => r.strs();
const readFlag = (r: Reader) => r.num() === 1;

function readForms(r: Reader): Forms {
	const out = new Forms();
	for (let n = r.num(); n; n--) {
		out.tags.push(readTag(r));
		out.texts.push(r.str());
	}
	return out;
}

function writeSpec(w: Writer, s: Spec): void {
	w.num(s.tn);
	w.num(s.av ? s.av.charCodeAt(0) : 0);
	w.num(s.flags);
}

function writeEntry(w: Writer, e: Entry): void {
	w.str(e.lemma);
	w.num(Buffer.byteLength(e.lemma.slice(0, e.cut)));
	for (const s of [...e.specs, e.front]) writeSpec(w, s);
}

const writeStr = (w: Writer, s: string) => w.str(s);
const writeNum = (w: Writer, n: number) => w.num(n);

/** kept remembers the answers of f. */
function kept<K, V>(f: (k: K) => V): (k: K) => V {
	const all = new Map<K, V>();
	return (k) => {
		let v = all.get(k);
		if (v === undefined) {
			if (all.size >= KEPT) all.clear();
			all.set(k, (v = f(k)));
		}
		return v;
	};
}

/** Engine runs the functions of lib.rs that need no files. */
export class Engine {
	private exports: Record<string, (...n: number[]) => number>;
	private memory: WebAssembly.Memory;
	private view = Buffer.alloc(0);
	private input = new Writer();

	constructor() {
		const module = new WebAssembly.Module(fs.readFileSync(MODULE));
		const { exports } = new WebAssembly.Instance(module, { host: { read: () => 0 } });
		this.exports = exports as typeof this.exports;
		this.memory = exports.memory as WebAssembly.Memory;
	}

	private at(at: number): Reader {
		if (this.view.buffer !== this.memory.buffer) this.view = Buffer.from(this.memory.buffer);
		return new Reader(this.view, at >>> 0);
	}

	protected hold(i: number, file: Shared | Uint8Array): void {
		const { b, at } = this.at(this.exports.hold(i, file.byteLength));
		b.set(file instanceof Uint8Array ? file : new Uint8Array(file), at);
	}

	protected call<T>(name: string, write: (w: Writer) => void, read: (r: Reader) => T): T {
		this.input.at = 0;
		write(this.input);
		const b = this.input.done();
		const room = this.at(this.exports.room(b.length));
		room.b.set(b, room.at);
		return read(this.at(this.exports[name]()));
	}

	/** asks makes a function that calls name with one thing. */
	protected asks<K, V>(name: string, write: (w: Writer, k: K) => void, read: (r: Reader) => V): (k: K) => V {
		return (k) =>
			this.call(
				name,
				(w) => write(w, k),
				read,
			);
	}

	entryForms = this.asks("entry_forms", writeEntry, readForms);
	/** fullForms has the cases of participles too. */
	fullForms = this.asks("full_forms", writeEntry, readForms);
	comparative = this.asks("comparative", writeStr, readForms);
	superlative = this.asks("superlative", writeStr, readForms);
	/** possessives gives each case of an entry, with the suffixes -ni, -si, -nsa, -mme and -nne. */
	possessives = this.asks("possessives", writeEntry, (r) => Array.from({ length: 2 * CASES }, () => Array.from({ length: 5 }, () => r.strs())));
	comparison = this.asks("comparison", writeEntry, (r): Comparison | undefined => {
		if (r.num()) return { better: r.strs(), best: r.strs(), adverb: r.strs(), more: r.strs(), most: r.strs() };
	});
	/** harmony is true of a word that takes back vowels. */
	harmony = this.asks("harmony", writeStr, readFlag);
	/** isBack goes by the letters of a word alone. */
	isBack = this.asks("back", writeStr, readFlag);
	/** isAgreeing is true of a word whose every part inflects. */
	isAgreeing = this.asks("agreeing", writeStr, readFlag);
	/** negations gives the forms of "ei" and of words that end in it. */
	negations = this.asks("negative", writeStr, readStrs);
	syllables = kept(this.asks("cut_syllables", writeStr, readStrs));
	/** stems gives what is left of a word without a possessive suffix. */
	stems = this.asks("stems", writeStr, readStrs);

	plainForms(lemma: string, s: Spec): Forms {
		return this.call(
			"plain_forms",
			(w) => {
				w.str(lemma);
				writeSpec(w, s);
			},
			readForms,
		);
	}

	/** formsWith gives the forms of head after front, with back vowels or front ones. */
	formsWith(front: string, head: string, s: Spec, back: boolean): Forms {
		return this.call(
			"forms_with",
			(w) => {
				w.str(front);
				w.str(head);
				writeSpec(w, s);
				w.num(Number(back));
			},
			readForms,
		);
	}

	/** transducer builds a map of keys, which come in order. */
	transducer(keys: Iterable<[string, number]>): Buffer {
		const MANY = 1 << 14;
		let some: [string, number][] = [];
		const put = () => {
			const write = (w: Writer) => {
				w.num(some.length);
				for (const [key, value] of some) {
					w.str(key);
					w.num(value);
				}
			};
			this.call("add_keys", write, () => {});
			some = [];
		};
		for (const x of keys) if (some.push(x) === MANY) put();
		put();
		return this.call(
			"built",
			() => {},
			({ b, at }) => Buffer.from(b.subarray(at + 4, at + 4 + b.readUInt32LE(at))),
		);
	}
}

/** Dict is the files of the word index. */
export type Dict = Shared[];

export const DICT = ["entries.bin", "postings.bin", "forms.fst", "lemmas.fst"];
const DEFS = 4;
const WEIGHTS = 5;

export function openDict(dir: string): Dict {
	return DICT.map((name) => read(`${dir}/${name}`));
}

export class Index extends Engine {
	readonly n: number;
	private entries: Buffer;
	private recs: Rec[] = [];

	constructor(dict: Dict) {
		super();
		dict.forEach((file, i) => this.hold(i, file));
		this.entries = Buffer.from(dict[0]);
		this.n = this.entries.readUInt32LE(0);
	}

	rec(id: number): Rec {
		return (this.recs[id] ??= this.read(id));
	}

	private read(id: number): Rec {
		const b = this.entries;
		const from = 4 + 4 * this.n + b.readUInt32LE(4 + 4 * id) + 2;
		const at = from + b.readUInt16LE(from - 2);
		const spec = (i: number) => ({ tn: b[at + i], av: b[at + i + 1] ? String.fromCharCode(b[at + i + 1]) : "", flags: b[at + i + 2] });
		return {
			lemma: b.toString("utf8", from, at),
			pos: b.readUInt16LE(at),
			homonym: b[at + 2],
			cut: b[at + 3] && b.toString("utf8", from, from + b[at + 3]).length,
			specs: [spec(4), spec(7), spec(10)],
			front: spec(13),
			labels: b[at + 16],
			source: b[at + 17],
		};
	}

	*all(): Generator<[number, Rec]> {
		for (let id = 0; id < this.n; id++) yield [id, this.rec(id)];
	}

	/** lookup gives the entries a form is of, from the best source that has any. */
	lookup = kept(this.asks("lookup", writeStr, readNums));
	lookupAll = this.asks("lookup_all", writeStr, readNums);
	byLemma = kept(this.asks("by_lemma", writeStr, readNums));
	exact = this.asks("exact", writeStr, readNums);
	/** lemmas gives what a word can be a form of, unless it says little. */
	lemmas = kept(this.asks("lemmas", writeStr, readStrs));
	/** isListed is true of all forms in the index, also those of no entry. */
	isListed = this.asks("listed", writeStr, readFlag);
	/** isCompound is true of modifiers followed by a form of a noun or adjective. */
	isCompound = this.asks("compound", writeStr, readFlag);
	/** isEmpty is true of words that say little on their own. */
	isEmpty = kept(this.asks("empty_word", writeNum, readFlag));
	/** analyse finds what a word is a form of, also with a possessive suffix or a clitic. */
	analyse = kept(
		this.asks("analyse", writeStr, (r) =>
			r.list((): Analysis => ({ id: r.num(), possessive: r.str(), clitic: r.str(), tags: r.list(() => readTag(r)) })),
		),
	);
	allForms = kept(this.asks("all_forms", writeNum, readForms));
	/** parts takes a compound in the dictionary apart. */
	parts = kept(this.asks("parts", writeNum, (r) => r.list((): Part => ({ surface: r.str(), lemma: r.str() }))));
	/** keys gives the lemmas that start with a text, in order and as they are looked up. */
	keys = this.asks("keys", writeStr, readStrs);
	/** split takes a word missing from the dictionary apart, if its end is a noun or adjective. */
	split = this.asks("split", writeStr, readStrs);

	/** inPerson turns "itsensä" to "itseni". */
	inPerson(word: string, own: string): string | undefined {
		return this.call("in_person", (w) => [word, own].forEach((s) => w.str(s)), readStrs)[0];
	}

	/** posOf gives all that a lemma can be. */
	posOf = kept((lemma: string) => this.byLemma(lemma).reduce((pos, id) => pos | this.rec(id).pos, 0));

	/** partsPage gives the parts of a compound as its page shows them. defs is first.bin. */
	partsPage(defs: Shared): (id: number) => string {
		this.hold(DEFS, defs);
		return this.asks("parts_page", writeNum, (r) => r.str());
	}

	/** top gives the entries whose lemmas start with a text, those of most weight first. */
	top(weights: Uint8Array): (start: string) => number[] {
		this.hold(WEIGHTS, weights);
		return this.asks("top", writeStr, readNums);
	}
}
