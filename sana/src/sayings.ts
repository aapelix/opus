/** Attaches what Wiktionary says to the entries, and sayings to their words. */

import fs from "node:fs";
import { ABBR, ADJ, ADV, CONJ, INTERJ, NEG, NUM, POSTP, PREP, PRON, SUBST, VERB, indexOf, openDict, type Index } from "./engine.ts";
import { Examples, fromOldBooks } from "./examples.ts";
import { parsed, read } from "./files.ts";
import { Senses, idiom, save, wikt, type Idiom, type Wikt } from "./senses.ts";
import { group, order, runes, tokens, unique } from "./text.ts";

const POS: Record<string, number> = {
	subst: SUBST,
	adj: ADJ,
	verb: VERB | NEG,
	adv: ADV,
	part: ADV,
	pron: PRON,
	num: NUM,
	interj: INTERJ,
	prep: PREP | POSTP,
	postp: PREP | POSTP,
	conj: CONJ,
	abbr: ABBR,
};

export const kotusPos = (wikt: string) => POS[wikt] ?? 0;

/** Typed is a word, and which of its inflection types it is of. */
const typed = (word: string, tn: number) => `${word.toLowerCase()} ${tn}`;

function bestEntry(ix: Index, w: Wikt, ids: number[], slots: Wikt[][]): number | undefined {
	const NOUN = SUBST | ADJ;
	const pos = kotusPos(w.pos);
	const own = (id: number) => ix.rec(id).pos;
	if (ids.length === 1) {
		const fits = w.type === null || !own(ids[0]) || own(ids[0]) & pos || (own(ids[0]) & NOUN && pos & NOUN);
		return fits ? ids[0] : undefined;
	}
	const fit = ids.filter((id) => own(id) & pos);
	return fit.find((id) => !slots[id].length) ?? fit[0];
}

function isSaying(w: Wikt): boolean {
	const DOMAINS = ["idiomi", "sanonta", "fraasi", "idiomaattinen"];
	const KINDS = ["verb", "interj", "fraasi", "idiomi", "sanonta"];
	return KINDS.includes(w.pos) || w.senses.some((s) => s.figurative || s.domain.some((d) => DOMAINS.includes(d)));
}

function asIdiom(w: Wikt): Idiom | undefined {
	const defs = w.senses.filter((s) => s.kind === "def");
	const examples = defs.flatMap((s) => s.examples).slice(0, 2);
	const gloss = defs.slice(0, 2).map((s) => s.text);
	if (!gloss.length) return;
	return idiom({ phrase: w.word, gloss: gloss.join("; "), examples: examples.map((x) => ({ text: x.text, source: x.source || null })) });
}

/** key is the same for sayings with the same words in another order. */
function key(phrase: string): string {
	return tokens(phrase)
		.filter((w) => w !== "olla" && !w.startsWith("jonk") && !w.startsWith("jolle"))
		.sort(order)
		.join(" ");
}

const letters = (phrase: string) => Array.from(tokens(phrase).join(" "));

/** isSame is true of spellings that differ in at most an eighth of the letters. */
function isSame(a: string[], b: string[]): boolean {
	const most = Math.floor(Math.max(a.length, b.length) / 8);
	if (!most || Math.abs(a.length - b.length) > most) return false;
	const row = b.map((_, i) => i + 1);
	for (const [i, x] of a.entries()) {
		let [diagonal, left] = [i, i + 1];
		for (let j = 0; j < b.length; j++) {
			left = Math.min(diagonal + Number(x !== b[j]), left + 1, row[j] + 1);
			[diagonal, row[j]] = [row[j], left];
		}
	}
	return row[b.length - 1] <= most;
}

/** lemmasOf gives the words of a phrase that can only be one, and mean something. */
function lemmasOf(ix: Index, phrase: string): string[] {
	const one = (t: string) => {
		const found = ix.lookup(t).map((id) => ix.rec(id));
		const isClear = ({ lemma, pos }: (typeof found)[0]) => lemma === found[0].lemma && !(pos & (CONJ | NEG | PRON)) && lemma !== "olla";
		return found.length && found.every(isClear) ? [found[0].lemma] : [];
	};
	return unique(tokens(phrase).flatMap(one));
}

/** build writes senses.bin from the lines of Wiktionary and old dictionaries. */
export function build(files: string[], dir: string): void {
	const ix = indexOf(openDict(dir));
	const byType = new Map<string, number[]>();
	const byLemma = new Map<string, number[]>();
	for (const [id, { lemma, specs }] of ix.all()) {
		group(byType, typed(lemma, specs[0].tn), id);
		group(byLemma, lemma, id);
	}
	const slots: Wikt[][] = Array.from({ length: ix.n }, () => []);
	let [ofType, ofWord, left, added] = [0, 0, 0, 0];
	const rest: Wikt[] = [];
	const sayings: Idiom[] = [];
	for (const line of files.flatMap((f) => [...parsed<Wikt>(read(f))])) {
		const w = wikt(line);
		const ids = w.type === null ? undefined : byType.get(typed(w.word, w.type));
		if (ids) {
			for (const id of ids) slots[id].push(wikt(line));
			ofType += ids.length;
		} else if (byLemma.has(w.word)) {
			rest.push(w);
		} else if (w.word.includes(" ") && isSaying(w)) {
			const i = asIdiom(w);
			if (i) sayings.push(i);
		}
	}
	for (const w of rest) {
		const id = bestEntry(ix, w, byLemma.get(w.word)!, slots);
		if (id === undefined) {
			left++;
			continue;
		}
		slots[id].push(w);
		ofWord++;
	}
	const glosses = new Map(sayings.map((i) => [i.phrase.toLowerCase(), i.gloss]));
	for (const i of slots.flat().flatMap((w) => w.idioms)) i.gloss ||= glosses.get(i.phrase.toLowerCase()) ?? "";
	// Only the letters of English are the same in both cases here.
	const plain = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
	for (const saying of sayings) {
		for (const l of lemmasOf(ix, saying.phrase)) {
			const ids = byLemma.get(l)!;
			const known = ids.flatMap((id) => slots[id]).flatMap((w) => w.idioms);
			if (known.some((i) => plain(i.phrase) === plain(saying.phrase))) continue;
			const id = ids.find((id) => slots[id].length);
			if (id === undefined) continue;
			slots[id][0].idioms.push(idiom(saying));
			added++;
		}
	}
	save(slots, dir);
	console.log(
		`${ofType} Wiktionary entries attached by inflection type, ${ofWord} by word, ${left} left out; ${added} sayings added to words`,
	);
}

/** add puts the sayings of another source in senses.bin, in place of those added before. */
export function add(file: string, dir: string): void {
	const ix = indexOf(openDict(dir));
	const slots = Array.from(Senses.open(dir).all(), ([, ws]) => ws.map(wikt));
	const known = new Map<string, Idiom[]>();
	const spelled: [string[], string][] = [];
	for (const w of slots.flat()) {
		w.idioms = w.idioms.filter((i) => i.source === undefined).map((i) => ({ ...i, en: undefined }));
		for (const i of w.idioms) {
			group(known, key(i.phrase), i);
			spelled.push([letters(i.phrase), key(i.phrase)]);
		}
	}
	const path = `${dir}/examples.jsonl`;
	const ex = fs.existsSync(path) ? [...Examples.read(read(path)).all()] : [];
	const quoted = new Set(ex.filter((x) => fromOldBooks(x.source)).map((x) => key(x.text)));
	const homeOf = (lemma: string) => ix.byLemma(lemma).find((id) => slots[id].length) ?? [];
	const seen = new Set<string>();
	const homeless: string[] = [];
	let [idioms, proverbs, old] = [0, 0, 0];
	for (const line of parsed<Idiom>(read(file))) {
		const i = idiom(line);
		const k = key(i.phrase);
		const l = letters(i.phrase);
		const near = known.has(k) ? k : spelled.find((s) => isSame(s[0], l))?.[1];
		const same = near === undefined ? undefined : known.get(near);
		if (same || quoted.has(k)) {
			old++;
			for (const o of same ?? []) if (!o.gloss) o.en = i.en;
			continue;
		}
		if (seen.has(k)) continue;
		seen.add(k);
		let homes = lemmasOf(ix, i.phrase).flatMap(homeOf);
		if (!homes.length) {
			const words = tokens(i.phrase).sort((a, b) => runes(b) - runes(a));
			homes = words.flatMap((w) => ix.lookup(w).flatMap((id) => homeOf(ix.rec(id).lemma))).slice(0, 1);
		}
		if (!homes.length) homeless.push(i.phrase);
		else if (i.proverb) proverbs++;
		else idioms++;
		for (const id of homes) slots[id][0].idioms.push(i);
	}
	save(slots, dir);
	const without = `${homeless.length} without a word: ${homeless.join(", ")}`;
	console.log(`${idioms} idioms and ${proverbs} proverbs added, ${old} already there, ${without}`);
}
