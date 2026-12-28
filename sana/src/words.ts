/** Lays out words.bin: the synonyms and sayings, the funny texts and the suggestions. */

import { WAYS, best, type Way } from "../../engine/src/words.ts";
import { ADJ, ADV, KOTUS, NEG, SUBST, VERB, caseOf, F, formOf, isParticiple, type Index } from "./engine.ts";
import type { Examples } from "./examples.ts";
import { Writer, text } from "./files.ts";
import { build } from "./fst.ts";
import { names } from "./names.ts";
import type { Senses } from "./senses.ts";
import { first, group, hasUpper, lines, norm, runes, sorted, spaced, sum, take, tokens, trim } from "./text.ts";

/** Clause is a part of a definition: the lemmas each of its words can be, and whether it starts with a base form. */
interface Clause {
	words: string[][];
	headed: boolean;
}

interface Saying {
	phrase: string;
	gloss: string;
	lemma: string;
	clauses: Clause[];
}

/** outside drops what is in parentheses. */
function outside(s: string): string {
	let depth = 0;
	let out = "";
	for (const c of s) {
		if (c === "(") depth++;
		if (depth <= 0 && c !== ")") out += c;
		if (c === ")") depth--;
	}
	return out;
}

function clauses(ix: Index, gloss: string): Clause[] {
	const MOST = 4;
	const SKIP = ["sanotaan", "käytetään", "joka", "jossa", "jota", "kun"];
	const out: Clause[] = [];
	for (const c of outside(gloss)
		.replace(/ (tai|eli|ja) /g, ",")
		.split(/[,;.:/]/)) {
		const words = tokens(c);
		if (words.some((w) => SKIP.includes(w))) continue;
		const known = words.map((w) => ({ w, lemmas: ix.lemmas(w) })).filter((x) => x.lemmas.length);
		if (known.length && known.length <= MOST) out.push({ headed: known[0].lemmas.includes(known[0].w), words: known.map((x) => x.lemmas) });
	}
	return out;
}

class Thesaurus {
	private synonyms = new Map<number, string[]>();
	private sayings: Saying[] = [];
	/** meaning has the sayings and clauses a lemma is in, in turn. */
	private meaning = new Map<string, number[]>();
	private ofWord = new Map<string, number[]>();

	constructor(ix: Index, senses: Senses) {
		const seen = new Map<string, number>();
		const reverse: [number, string][] = [];
		for (const [id, ws] of senses.all()) {
			const { lemma } = ix.rec(id);
			for (const w of ws) {
				for (const s of w.related.flatMap(([kind, words]) => (kind === "Synonyymit" ? words.map(trim) : []))) {
					if (!s || /[:&([{/~]/.test(s)) continue;
					group(this.synonyms, id, s);
					for (const other of ix.byLemma(s)) reverse.push([other, lemma]);
				}
				for (const { phrase, gloss } of w.idioms) {
					if (phrase.includes("~")) continue;
					const key = norm(phrase);
					let at = seen.get(key);
					if (at === undefined) seen.set(key, (at = this.say(ix, phrase, gloss, lemma)));
					if (!this.ofWord.get(norm(lemma))?.includes(at)) group(this.ofWord, norm(lemma), at);
				}
			}
		}
		for (const [id, lemma] of reverse) group(this.synonyms, id, lemma);
	}

	private say(ix: Index, phrase: string, gloss: string, lemma: string): number {
		const all = clauses(ix, gloss);
		const at = this.sayings.push({ phrase, gloss, lemma, clauses: all }) - 1;
		all.forEach((c, k) => {
			for (const l of c.words.flat()) {
				group(this.meaning, l, at);
				group(this.meaning, l, k);
			}
		});
		return at;
	}

	write(w: Writer, mark: () => void): void {
		mark();
		w.u32(this.synonyms.size);
		let at = w.reserve(2 * this.synonyms.size);
		[...this.synonyms]
			.sort((a, b) => a[0] - b[0])
			.forEach(([id, v], i) => {
				w.put(at + 8 * i, id);
				w.mark(at + 8 * i + 4);
				w.strs(v);
			});
		const meaning = sorted(this.meaning);
		const place = new Map(meaning.map(([k], i) => [k, i]));
		mark();
		w.u32(this.sayings.length);
		at = w.reserve(this.sayings.length);
		this.sayings.forEach((s, i) => {
			w.mark(at + 4 * i);
			for (const x of [s.phrase, s.gloss, s.lemma]) w.str(x);
			w.num(s.clauses.length);
			for (const c of s.clauses) {
				w.num(2 * c.words.length + Number(c.headed));
				for (const set of c.words) w.nums(set.map((l) => place.get(l)!));
			}
		});
		mark();
		w.table(meaning, (v) => {
			w.num(v.length / 2);
			for (const n of v) w.num(n);
		});
		mark();
		w.table(sorted(this.ofWord), (v) => w.nums(v));
	}
}

interface Idiom {
	phrase: string[];
	then: string[];
	like: string;
	way: Way;
	rude: boolean;
}

interface Fixed {
	then: string[];
	instead: string;
	rude: boolean;
}

const RUDE = /perse|persi|pask|pieru|piere|helvet|perkel|saatan|jumalaut|turpa|munassa|(?<![a-z0-9])(kus|piru)/i;

const SLOTS = ["joku", "jokin", "jku", "jkin", "jk", "jnk", "jnkn", "jtk", "jstk", "jkn", "tms", "esim"];
const SLOT = /^(jokin|joku|jonk|jota|jost|joss|joll|jolt|johon|joksi)/;

/** isSlot is true of "joku" and the like, which stand for some other word. */
export function isSlot(ix: Index, w: string): boolean {
	return SLOTS.includes(w) || SLOT.test(w) || ix.lookup(w).some((id) => SLOTS.includes(ix.rec(id).lemma));
}

function wayOf(ix: Index, p: string[], about: string, then: string[]): Way | undefined {
	const end = p[p.length - 1];
	const [pos, start] = [ix.posOf(about), ix.posOf(p[0])];
	const last = ix.posOf(end) || ix.posOf(ix.split(end)[1]);
	const participle = () => ix.analyse(end).some((a) => a.tags.some((t) => isParticiple(formOf(t)) && caseOf(t) === F.NOM_SG));
	if (pos & VERB) return start & VERB ? "verb" : undefined;
	if (then.length) return;
	if (p[1] === "kuin") return p[0] === about ? "simile" : undefined;
	if (pos & ADJ && (last & ADJ || participle())) return "noun";
	if (pos === SUBST) return last & SUBST && !(start & VERB) ? "noun" : undefined;
	if (pos === ADV) return !(start & (VERB | NEG)) && p[0] !== "ei" ? "fixed" : undefined;
}

/** idiom reads a phrase that says a word, and how it follows the word's form. */
function idiom(ix: Index, phrase: string, about: string, then: string[]): Idiom | undefined {
	const LONGEST = 9;
	if (!ix.byLemma(about).length) return;
	phrase = outside(phrase);
	const p = spaced(phrase);
	if (/[[~/,!?:".…]/.test(phrase) || !p.length || p.length > LONGEST || p.some((w) => isSlot(ix, norm(w)))) return;
	if (!hasUpper(p[0].slice(first(p[0]).length))) p[0] = norm(p[0]);
	const way = wayOf(ix, p, about, then);
	return way === undefined ? undefined : { phrase: p, then, like: "", way, rude: false };
}

const PERSONS = [
	["en", "ni"],
	["et", "si"],
	["ei", ""],
	["emme", "mme"],
	["ette", "nne"],
	["eivät", ""],
];

/** cut splits s at sep, or gives nothing if s does not have it. */
export function cut(s: string, sep: string): [string, string] | undefined {
	const at = s.indexOf(sep);
	return at < 0 ? undefined : [s.slice(0, at), s.slice(at + sep.length)];
}

/** rulesOf takes the rules out of what an idiom stands for: "voida:+:-o" to "voida" and those two. */
function rulesOf(s: string): [string, string[]] {
	return [s.replace(/:\S+/g, ""), Array.from(s.matchAll(/:-?[^\s:]+/g), (m) => m[0])];
}

class Lexicon {
	private idioms = new Map<string, Idiom[]>();
	private fixed = new Map<string, Fixed[]>();

	constructor(ix: Index, text: string) {
		for (const line of lines(text).map(trim)) {
			if (line && !line.startsWith("#") && !this.learn(ix, line)) console.error(`can't use: ${line}`);
		}
	}

	private learn(ix: Index, line: string): boolean {
		if (line.startsWith("~ ")) {
			const [bare, rules] = rulesOf(line.slice(2));
			const p = spaced(bare);
			if (p.length !== 2 || p.some((w) => !(ix.posOf(w) & VERB))) return false;
			group(this.idioms, p[0], { phrase: p, then: rules, like: "", way: "double", rude: false });
			return true;
		}
		const pair = cut(line, " | ");
		if (!pair) return false;
		const [left, right] = pair;
		if (left.startsWith("= ")) {
			this.learnFixed(ix, left.slice(2), right);
			return true;
		}
		const [bare, rules] = rulesOf(left);
		const [about, ...then] = tokens(bare);
		const [own, like] = cut(right, "=") ?? ["", right];
		const i = about ? idiom(ix, like, about, then) : undefined;
		if (!i) return false;
		i.rude = RUDE.test(line);
		i.then = [...then, ...rules];
		if (own) [i.phrase, i.like] = [[own], like];
		group(this.idioms, about, i);
		return true;
	}

	/** learnFixed fills in "EI", the negation, in each person, and "EI3" in the third. */
	private learnFixed(ix: Index, left: string, right: string): void {
		const persons = left.includes("EI3") ? PERSONS.slice(2, 3) : left.includes("EI") ? PERSONS : [["", ""]];
		for (const [no, own] of persons) {
			const fill = (s: string) => s.replace(/EI3?/g, no);
			const [bare, rules] = rulesOf(fill(left));
			// What must come before the first word is a part of the key.
			const [, before = "", rest] = bare.match(/^([,^] )?(.*)$/)!;
			const [start, ...then] = spaced(rest);
			let instead = fill(right);
			if (own) {
				instead = instead
					.split(" ")
					.map((w) => ix.inPerson(w, own) ?? w)
					.join(" ");
			}
			group(this.fixed, before + start, { then: [...then, ...rules], rude: RUDE.test(instead), instead });
		}
	}

	write(w: Writer): void {
		const at = w.reserve(2);
		w.mark(at);
		w.table(sorted(this.idioms), (v) => {
			w.num(v.length);
			for (const i of v) {
				w.num(2 * WAYS.indexOf(i.way) + Number(i.rude));
				w.strs(i.phrase);
				w.strs(i.then);
				w.str(i.like);
			}
		});
		w.mark(at + 4);
		w.table(sorted(this.fixed), (v) => {
			w.num(v.length);
			for (const x of v) {
				w.num(Number(x.rude));
				w.strs(x.then);
				w.str(x.instead);
			}
		});
	}
}

/** weigh says how common each entry is. */
function weigh(ix: Index, senses: Senses, ex: Examples): Buffer {
	const out = new Writer();
	for (const [id, ws] of senses.all()) {
		const { lemma, source } = ix.rec(id);
		const said = sum(ws.map((w) => 2 * w.idioms.length + sum(w.related.map((r) => r[1].length))));
		out.u16(Math.min(ex.count(lemma) + (source === KOTUS ? 5 : 0) + said, 0xffff));
	}
	return out.done();
}

/** starts gives what many words start with. */
function starts(ix: Index): string[] {
	const MANY = 500;
	const keys: string[] = [];
	ix.complete("", (key) => keys.push(key));
	const out = new Set<string>();
	// So many words after this one, what is the same is the same in all between.
	for (let i = MANY; i < keys.length; i++) {
		for (let n = 2; n <= runes(keys[i]); n++) {
			const start = take(keys[i], n);
			if (!keys[i - MANY].startsWith(start)) break;
			out.add(start);
		}
	}
	return [...out];
}

export async function words(ix: Index, senses: Senses, ex: Examples): Promise<Buffer> {
	const w = new Writer();
	let next = w.reserve(12);
	const mark = () => {
		w.mark(next);
		next += 4;
	};
	const weights = weigh(ix, senses, ex);
	mark();
	w.bytes(weights);
	mark();
	w.bytes(build((await names(ix, ex)).map((name) => [name, 0])));
	mark();
	const top = (start: string) => best(ix, start, (id) => weights.readUInt16LE(2 * id));
	w.table(sorted(new Map(starts(ix).map((s) => [s, top(s)]))), (v) => w.nums(v));
	new Thesaurus(ix, senses).write(w, mark);
	const [shared, ...parts] = text("idioms").split("\n[");
	const styles = new Map(parts.map((p) => cut(p, "]")!));
	for (const s of [shared, text("dark"), ...["rento", "juhlava", "törkeä"].map((name) => styles.get(name)!)]) {
		mark();
		new Lexicon(ix, s).write(w);
	}
	return w.done();
}
