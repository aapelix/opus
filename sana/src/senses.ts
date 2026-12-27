/** What Wiktionary and the old dictionaries say of each entry: senses.bin. */

import { Writer, read, write, type Shared } from "./files.ts";
import { hash, unique } from "./text.ts";

export interface Example {
	text: string;
	source: string;
	quote: boolean;
}

export interface Sense {
	kind: string;
	text: string;
	sub: boolean;
	figurative: boolean;
	register: string[];
	scope: string | null;
	domain: string[];
	note: string | null;
	tpl: string | null;
	base: string | null;
	examples: Example[];
}

export interface Quote {
	text: string;
	source: string | null;
}

export interface Idiom {
	phrase: string;
	gloss: string;
	en?: string;
	proverb?: boolean;
	source?: string | null;
	examples: Quote[];
}

export interface Wikt {
	word: string;
	pos: string;
	type: number | null;
	senses: Sense[];
	/** related holds kinds, such as "Synonyymit", with their words. */
	related: [string, string[]][];
	idioms: Idiom[];
	quotes?: Quote[];
	source?: string | null;
}

/** Some is what a line has of T: any of it may be missing, and of its lists of things too. */
type Some<T> = { [K in keyof T]?: T[K] extends (Example | Quote | Idiom | Sense)[] | undefined ? Some<NonNullable<T[K]>[number]>[] : T[K] };

const MARKUP = /\[\[|\]\]|\{\{|\}\}/;

/** tidy takes the wiki markup from a text that broken or odd markup was left in: of a link or template it keeps what shows. */
export function tidy(s: string): string {
	if (!MARKUP.test(s)) return s;
	return s
		.replace(/\[\[[^[\]|]*\|/g, "")
		.replace(/\[\[|\]\]|\]\[/g, "")
		.replace(/\{\{[^{}|]*\|([^{}]*)\}\}/g, "$1")
		.replace(/\{\{.*?\}\}+|\{\{|\}\}/g, "")
		.replace(/''+/g, "")
		.replace(/\s+(?=\.|$)/g, "")
		.trim();
}

/** labels are tidied together, as a link may have been cut in two at its bar. */
const labels = (v: string[]): string[] => (v.some((s) => MARKUP.test(s)) ? tidy(v.join("|")).split("|") : v);

/** listed gives the words of a list that was cut at its bars, templates and all. */
function listed(words: string[]): string[] {
	const all = words.join("|");
	if (!MARKUP.test(all)) return words;
	const parts = all
		.replace(/\{\{[^{}|]*(\|(fi|v)(?=\|))*/g, "|")
		.replace(/\[\[([^[\]|]*)\|[^[\]|]*/g, "|$1")
		.replace(/\([^)]*\)|''+/g, "")
		.split(/[|;,[\]{}]+/);
	return unique(parts.map((s) => s.trim()).filter((s) => /\p{L}/u.test(s)));
}

const quotes = (v: Some<Quote>[] = []): Quote[] => v.map(({ text = "", source = null }) => ({ text: tidy(text), source }));

const examples = (v: Some<Example>[] = []): Example[] => v.map(({ text = "", source = "", quote = false }) => ({ text: tidy(text), source, quote }));

/** idiom fills in what a line lacks. */
export function idiom(x: Some<Idiom>): Idiom {
	const { phrase = "", gloss = "", en, proverb, source } = x;
	return { phrase, gloss, en: en || undefined, proverb: proverb || undefined, source: source ?? undefined, examples: quotes(x.examples) };
}

function sense(x: Some<Sense>): Sense {
	const { kind = "", text = "", sub = false, figurative = false, register = [], domain = [] } = x;
	const { scope = null, note = null, tpl = null, base = null } = x;
	return { kind, text: tidy(text), sub, figurative, register, scope, domain: labels(domain), note, tpl, base, examples: examples(x.examples) };
}

/** wikt fills in what a line lacks. */
export function wikt(x: Some<Wikt>): Wikt {
	const { word = "", pos = "", type = null, senses = [], related = [], idioms = [], source } = x;
	const quoted = x.quotes?.length ? quotes(x.quotes) : undefined;
	return { word, pos, type, senses: senses.map(sense), related: related.map(([kind, words]) => [kind, listed(words)]), idioms: idioms.map(idiom), quotes: quoted, source: source ?? undefined };
}

/** Senses are by the number of the entry. */
export class Senses {
	readonly file: Shared;
	readonly n: number;
	private b: Buffer;
	private kept: Wikt[][] = [];

	constructor(file: Shared) {
		this.file = file;
		this.b = Buffer.from(file);
		this.n = this.b.readUInt32LE(0);
	}

	static open(dir: string): Senses {
		return new Senses(read(`${dir}/senses.bin`));
	}

	of(id: number): Wikt[] {
		return (this.kept[id] ??= this.read(id));
	}

	private read(id: number): Wikt[] {
		const place = (i: number) => (i < this.n ? this.b.readUInt32LE(4 + 4 * i) : this.b.length);
		const [from, to] = [place(id), place(id + 1)];
		return from === to ? [] : JSON.parse(this.b.toString("utf8", from, to)).map(wikt);
	}

	*all(): Generator<[number, Wikt[]]> {
		for (let id = 0; id < this.n; id++) yield [id, this.of(id)];
	}
}

export function save(all: Wikt[][], dir: string): void {
	const w = new Writer();
	w.u32(all.length);
	const places = w.reserve(all.length);
	all.forEach((ws, i) => {
		w.mark(places + 4 * i);
		if (ws.length) w.bytes(Buffer.from(JSON.stringify(ws)));
	});
	write(`${dir}/senses.bin`, w.done());
}

/** key names a definition in the examples. */
export function key(text: string): string {
	return hash(text).toString(16).padStart(8, "0");
}

export function first(ws: Wikt[]): Sense | undefined {
	for (const w of ws) for (const s of w.senses) if (s.kind === "def" && s.text) return s;
}

/** firsts lays out first.bin, the first definition of each entry. */
export function firsts(all: Senses): Buffer {
	const w = new Writer();
	const places = w.reserve(all.n + 1);
	for (const [id, ws] of all.all()) {
		w.mark(places + 4 * id);
		const d = first(ws);
		if (d) [d.text, ...d.register].forEach((s) => w.str(s));
	}
	w.mark(places + 4 * all.n);
	return w.done();
}
