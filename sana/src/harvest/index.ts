/** Picks example sentences for each word, and the sense they use. */

import { indexOf, type Index, isVerb, openDict } from "../engine.ts";
import { parsed, read, write } from "../files.ts";
import { Senses, wikt, type Wikt } from "../senses.ts";
import { group, isAlphanumeric, last, norm, order, runes, sorted, spaced, startsUpper, tokens, trim, words } from "../text.ts";
import { Grammar, classes } from "./grammar.ts";
import { Lemmas, bagOf, has, splitCompound, type Bag } from "./lemmas.ts";
import { direct, modernise, resolve, today } from "./old.ts";
import { Judge, Model, definitions, type Def } from "./senses.ts";
import { Space } from "./space.ts";

interface Sentence {
	text: string;
	source?: string;
	kind?: string;
	/** chair is true of what the speaker of the parliament says. */
	chair?: boolean;
	url?: string;
}

/** KINDS are in the order they are shown in. */
const KINDS = ["tatoeba", "kivi", "sananlasku", "eduskunta", "wikipedia", "kirja", "finlex"];
const [TATOEBA, KIVI, SAYING, , WIKIPEDIA] = KINDS.keys();
const OLD = ["kivi", "sananlasku", "kirja"];

const PER_SENSE = 8;
const PER_UNKNOWN = 12;
const PER_UNDEFINED = 5;
/** EVERYDAY is how many sentences of Tatoeba a sense has besides the others. */
const EVERYDAY = 2;
/** POOL is how many sentences of a kind are looked at for a word. */
const POOL = 40;
/** LESSON is how many sentences there are to each one the grammar reads. */
const LESSON = 8;
/** ARTICLE is how many sentences of an article tell what it is about. */
const ARTICLE = 4;

interface Kept {
	text: string;
	original?: string;
	source: string;
	url: string;
	rank: number;
	bag: Bag;
}

/** Found is a word of a sentence that can only have one lemma. */
interface Found {
	lemma: string;
	/** isWeak is true if only the end of a compound was found. */
	isWeak: boolean;
	surface: string;
	ids: number[];
}

interface Candidate {
	score: number;
	k: Kept;
	word: Found;
}

/** Placed is a sentence with the number of the sense it uses, if that is known, and how sure that is. */
interface Placed {
	c: Candidate;
	sense?: number;
	sure: number;
}

/** find gives the lemmas of a text, and none if it does not look Finnish. */
function find(ix: Index, text: string, isOld: boolean): Found[] | undefined {
	const all = tokens(text);
	const out = new Map<string, Found>();
	let known = 0;
	for (const [at, surface] of all.entries()) {
		let ids = direct(ix, surface);
		if (!ids.length && isOld) ids = resolve(ix, today(ix, surface));
		const isWeak = !ids.length;
		if (isWeak) {
			const head = splitCompound(ix, surface).pop();
			if (head === undefined) continue;
			const isLong = (id: number) => !isVerb(ix.rec(id)) && runes(ix.rec(id).lemma) >= 5;
			if (at > 0) ids = ix.lookup(head).filter(isLong);
		}
		known++;
		if (!ids.length) continue;
		const { lemma } = ix.rec(ids[0]);
		if (ids.some((id) => ix.rec(id).lemma !== lemma)) continue;
		const best = out.get(lemma);
		const isBetter = !best || Number(isWeak) - Number(best.isWeak) || order(surface, best.surface);
		if (isBetter === true || isBetter < 0) out.set(lemma, { lemma, isWeak, surface, ids });
	}
	const least = isOld ? 0.5 : 0.7;
	return all.length && known / all.length >= least ? [...out.values()] : undefined;
}

/** Reading is all that is read from the sentences. */
interface Reading {
	count: number;
	all: Kept[];
	/** best has the best sentences of each kind for each lemma. */
	best: Map<string, Candidate[][]>;
}

function readAll(ix: Index, lemmas: Lemmas, grammar: Grammar, inputs: string[]): Reading {
	const out: Reading = { count: 0, all: [], best: new Map() };
	for (const input of inputs) {
		for (const { text: written, source = "", kind = "", chair, url = "" } of parsed<Sentence>(read(input))) {
			out.count++;
			const isRespelled = kind === "sananlasku" || kind === "kirja";
			const text = isRespelled ? modernise(ix, written, kind === "kirja") : written;
			const isChanged = isRespelled && written.replaceAll("w", "v").replaceAll("W", "V") !== text;
			const found = find(ix, text, OLD.includes(kind));
			if (!found) continue;
			const rank = KINDS.includes(kind) ? KINDS.indexOf(kind) : KINDS.length;
			if (out.all.length % LESSON === 0) grammar.read(text);
			const k = { text, original: isChanged ? written : undefined, source, url, rank, bag: lemmas.bag(text) };
			out.all.push(k);
			const ideal = rank === TATOEBA ? 6 : 11;
			const score = 100 - Math.abs(spaced(text).length - ideal) * 3 - (chair ? 30 : 0);
			for (const word of found) keep(out.best, { score: score - (word.isWeak ? 12 : 0), k, word });
		}
	}
	return out;
}

/** keep puts a sentence in its place among the best ones, if it is one. */
function keep(best: Reading["best"], c: Candidate): void {
	let pools = best.get(c.word.lemma);
	if (!pools) best.set(c.word.lemma, (pools = Array.from({ length: KINDS.length + 1 }, () => [])));
	const pool = pools[c.k.rank];
	let at = pool.length;
	while (at > 0 && pool[at - 1].score < c.score) at--;
	if (at >= POOL) return;
	pool.splice(at, 0, c);
	if (pool.length > POOL) pool.pop();
}

/** Picker finds the senses that sentences use. */
class Picker {
	private ix: Index;
	private senses: Wikt[][];
	private judge: Judge;
	private model: Model;
	private grammar: Grammar;
	private articles = new Map<string, Kept[]>();

	constructor(judge: Judge, model: Model, grammar: Grammar, senses: Wikt[][], all: Kept[]) {
		this.ix = judge.lemmas.ix;
		[this.judge, this.model, this.grammar, this.senses] = [judge, model, grammar, senses];
		for (const k of all) if (k.rank === WIKIPEDIA) group(this.articles, k.source, k);
	}

	/** articleOf is what the article of a sentence is about, if enough of it is known. */
	private articleOf(k: Kept, target: number) {
		const all = k.rank === WIKIPEDIA ? this.articles.get(k.source)! : [];
		if (all.length < ARTICLE) return;
		return this.judge.contextOf(target, bagOf([...all.flatMap((k) => k.bag), ...this.judge.lemmas.bag(k.source)]));
	}

	/** place gives the sentences of a lemma in the order they are to be shown in, and the keys of its senses. */
	place(lemma: string, sentences: Candidate[]): { keys: string[]; placed: Placed[] } {
		const { ix, judge } = this;
		const ids = ix.byLemma(lemma);
		const target = ids[0];
		const defs = definitions(ix, this.senses, lemma);
		const meanings = defs.map((d) => judge.meaning(target, d.sense));
		const idioms = ids.flatMap((id) => this.senses[id]).flatMap((w) => w.idioms);
		const telling = (b: Bag) => b.filter((w) => w !== target && judge.space.tells(w));
		const sayings = idioms.map((i) => telling(judge.lemmas.bag(i.phrase))).filter((b) => b.length);
		const placed = sentences.flatMap((c): Placed[] => {
			const { k, word } = c;
			if (isName(lemma, word.surface, k.text)) return [];
			const isSaying = defs.length > 1 && sayings.some((s) => s.every((w) => has(k.bag, w)));
			const own = this.candidates(defs, word, k.text);
			const fits = isSaying ? [] : own;
			if (!fits.length) return [{ c, sure: 0 }];
			if (fits.length === 1) return [{ c, sense: fits[0], sure: Infinity }];
			const isModern = ![KIVI, SAYING].includes(k.rank);
			const some = fits.map((i) => meanings[i]);
			const found = this.model.choose(judge, some, judge.context(target, k.text), this.articleOf(k, target), target, isModern);
			return [found ? { c, sense: fits[found[0]], sure: found[1] } : { c, sure: 0 }];
		});
		const bySure = (a: Placed, b: Placed) => (a.sure === b.sure ? 0 : b.sure - a.sure);
		placed.sort((a, b) => a.c.k.rank - b.c.k.rank || bySure(a, b));
		return { keys: meanings.map((m) => m.key), placed };
	}

	/** candidates gives the senses that the word can have by its grammar. */
	private candidates(defs: Def[], word: Found, text: string): number[] {
		const ANY = 0xff;
		const entries = word.ids.map((id) => {
			const own = defs.reduce((c, d) => (d.under.includes(id) ? c | d.classes : c), 0);
			return { id, classes: own || classes(this.ix.rec(id).pos) };
		});
		let fits = [...defs.keys()].filter((i) => defs[i].under.some((e) => word.ids.includes(e)));
		const all = [...entries.map((e) => e.classes), ...fits.map((i) => defs[i].classes)];
		let own = ANY;
		if (all.some((c) => c !== all[0]) && !all.includes(0)) {
			const found = this.grammar.class(text, word.surface, entries);
			if (found === undefined) return [];
			own = found;
			const some = entries.filter((e) => e.classes & own).map((e) => e.id);
			fits = fits.filter((i) => defs[i].classes & own && defs[i].under.some((id) => some.includes(id)));
		}
		const isUndefined = (e: (typeof entries)[0]) => !defs.some((d) => d.under.includes(e.id)) && (own === ANY || e.classes & own);
		if (entries.some(isUndefined)) return [];
		// A sense that narrows the one before it is no choice of its own.
		const narrows = (i: number) => /^(?:erityisesti|etenkin|varsinkin) /.test(defs[i].sense.text.replace(/^\(+/, "").toLowerCase());
		return fits.filter((i) => i === 0 || !narrows(i) || !fits.includes(i - 1));
	}
}

/** pick takes the best sentences for each sense. */
function pick(placed: Placed[], hasSenses: boolean): Placed[] {
	const counts = new Map<number | undefined, number>();
	const everyday: [number | undefined, Bag][] = [];
	return placed.filter(({ c: { k }, sense }) => {
		if (k.rank === TATOEBA) {
			if (everyday.filter((x) => x[0] === sense).length >= EVERYDAY || everyday.some((x) => isAlike(x[1], k.bag))) return false;
			everyday.push([sense, k.bag]);
			return true;
		}
		const n = counts.get(sense) ?? 0;
		if (n >= (sense !== undefined ? PER_SENSE : hasSenses ? PER_UNKNOWN : PER_UNDEFINED)) return false;
		counts.set(sense, n + 1);
		return true;
	});
}

export async function harvest(dir: string, inputs: string[], out: string): Promise<void> {
	const ix = indexOf(openDict(dir));
	const senses = Array.from(Senses.open(dir).all(), ([, ws]) => ws.map(wikt));
	const [lemmas, grammar] = [new Lemmas(ix), new Grammar(ix)];
	const { count, all, best } = readAll(ix, lemmas, grammar, inputs);

	const defs = senses.flat().flatMap((w) => w.senses.filter((s) => s.kind === "def").map((s) => `${w.word} ${s.text}`));
	const judge = new Judge(new Space(ix.n, [...all.map((k) => k.bag), ...defs.map((t) => lemmas.bag(t))]), lemmas);
	const [model, report] = await Model.learn(judge, senses);
	const picker = new Picker(judge, model, grammar, senses, all);

	const rows: string[] = [];
	let [weak, sure, unsure] = [0, 0, 0];
	for (const [lemma, pools] of sorted(best)) {
		const sentences = pools.flat();
		weak += Number(sentences.every((c) => c.word.isWeak));
		const { keys, placed } = picker.place(lemma, sentences);
		for (const { c, sense } of pick(placed, keys.length > 0)) {
			const { text, original, source, url } = c.k;
			if (sense === undefined) unsure++;
			else sure++;
			const line = { lemma, original, sense: sense === undefined ? undefined : keys[sense], source, text: highlight(text, c.word.surface) };
			rows.push(`${JSON.stringify({ ...line, url: url || undefined })}\n`);
		}
	}
	write(out, Buffer.from(rows.join("")));
	console.log(
		`${count} sentences, ${all.length} Finnish, ${best.size} lemmas with an example (${weak} only via compound heads); ` +
			`${sure} examples under a sense, ${unsure} with the sense unknown\n${report}`,
	);
}

function placeOf(text: string, surface: string): [number, number] | undefined {
	return words(text).find(([from, to]) => norm(text.slice(from, to)) === surface);
}

/** isAlike is true of sentences that share at least half of their words. */
function isAlike(a: Bag, b: Bag): boolean {
	return 2 * a.filter((w) => has(b, w)).length >= Math.min(a.length, b.length);
}

/** isName is true of a capital letter in the middle of a sentence. */
export function isName(lemma: string, surface: string, text: string): boolean {
	const at = startsUpper(lemma) ? undefined : placeOf(text, surface);
	if (!at || !startsUpper(text.slice(at[0]))) return false;
	const before = last(trim(`.${text.slice(0, at[0]).replace(/-+$/, "")}`));
	return isAlphanumeric(before) || ",;)".includes(before);
}

export function highlight(text: string, surface: string): string {
	const at = placeOf(text, surface);
	return at ? `${text.slice(0, at[0])}**${text.slice(...at)}**${text.slice(at[1])}` : text;
}
