/** Finds what a word in an old book is today. */

import { ADJ, isVerb, possessiveStems, type Index } from "../engine.ts";
import { bytes, last, runes, startsUpper, upperFirst } from "../text.ts";

const CLITICS = "kaan kään kin han hän pas päs pa pä ko kö".split(" ");
const COMPARATIVES = "mpi mman mpaa mpää mma mmä mmi mpa mpä".split(" ");
const FIXED: Record<string, string> = {
	ele: "älä",
	elä: "älä",
	elkää: "älkää",
	elköön: "älköön",
	elkämme: "älkäämme",
	ompi: "on",
	onpi: "on",
	kuki: "kukin",
	miki: "mikin",
	äiä: "äijä",
	äiän: "äijän",
	äitin: "äidin",
	kewiät: "kevät",
	warahin: "varahin",
	mettä: "metsä",
	"kell'": "kellä",
	"sill'": "sillä",
};
type Swaps = [string, string][];
const ENDS: Swaps = [
	["llen", "lle"],
	["mma", "mme"],
	["mmä", "mme"],
	["nunna", "nut"],
	["nynnä", "nyt"],
	["tonna", "ton"],
	["tönnä", "tön"],
	["hia", "ita"],
	["hiä", "itä"],
	["hilla", "illa"],
	["hillä", "illä"],
];
const LONG: Swaps = [
	["oa", "aa"],
	["öä", "ää"],
	["eä", "ää"],
];
const INSIDE: Swaps = [
	["ia", "ea"],
	["iä", "eä"],
	["ia", "ija"],
	["iä", "ijä"],
	["iu", "eu"],
	["ios", "ijos"],
	["oinen", "onen"],
	["oise", "ose"],
	["oist", "ost"],
	["one", "oine"],
	["öne", "öine"],
	["ane", "aine"],
	["äne", "äine"],
	["ase", "aise"],
	["äse", "äise"],
	["ua", "uva"],
	["uo", "uvo"],
	["yä", "yvä"],
	["yö", "yvö"],
];

/** isVowel leaves out "å", which only names have. */
const isVowel = (c: string) => /^[aeiouyäö]$/.test(c);

/** firstOf gives the first list that is not empty. */
function firstOf(words: Iterable<string>, of: (w: string) => number[]): number[] {
	for (const w of words) {
		const ids = of(w);
		if (ids.length) return ids;
	}
	return [];
}

/** direct also takes possessive suffixes off. */
export function direct(ix: Index, w: string): number[] {
	const own = ix.lookup(w);
	return own.length ? own : firstOf(possessiveStems(w), (s) => ix.lookup(s));
}

/** resolve also takes clitics off. */
export function resolve(ix: Index, w: string): number[] {
	const bare = CLITICS.filter((c) => w.endsWith(c)).map((c) => w.slice(0, -c.length));
	return firstOf([w, ...bare.filter((s) => runes(s) >= 2)], (s) => direct(ix, s));
}

function isComparative(ix: Index, w: string): boolean {
	const isAdj = (s: string) => ix.lookup(s).some((id) => ix.rec(id).pos & ADJ);
	return COMPARATIVES.some((end) => {
		const at = w.lastIndexOf(end);
		const stem = w.slice(0, Math.max(at, 0));
		if (at < 0 || bytes(stem) <= 2 || bytes(w.slice(at)) > bytes(end) + 5) return false;
		if (isAdj(stem) || isAdj(`${stem}n`)) return true;
		return stem.endsWith("e") && ["a", "ä"].some((x) => isAdj(stem.slice(0, -1) + x));
	});
}

const swapped = (w: string, swaps: Swaps) => swaps.flatMap(([from, to]) => (w.endsWith(from) ? [w.slice(0, -from.length) + to] : []));

/** inside gives w with from changed in one place, but not at its start. */
function inside(w: string, [from, to]: [string, string]): string[] {
	const out = [];
	for (let i = w.indexOf(from); i >= 0; i = w.indexOf(from, i + from.length)) {
		if (i > 0) out.push(w.slice(0, i) + to + w.slice(i + from.length));
	}
	return out;
}

/** variants gives ways to write w today, the likeliest first. */
function variants(ix: Index, w: string): string[] {
	if (w.endsWith("'")) {
		const s = w.slice(0, -1);
		return (isVowel(last(s)) ? ["", "a", "ä", "e", "n"] : ["a", "ä", "i", "e", "n"]).map((e) => s + e);
	}
	const v: string[] = [];
	if (w.endsWith("ki")) v.push(`${w}n`);
	const s = w.slice(0, -2);
	if (w.endsWith("pi") && isVowel(last(s))) {
		v.push(...[s + last(s), s].filter((f) => ix.lookup(f).some((id) => isVerb(ix.rec(id)))));
	}
	v.push(...swapped(w, ENDS));
	for (let i = 3; i < w.length - 1; i++) {
		if (w[i] === "h" && isVowel(w[i - 1]) && isVowel(w[i + 1])) v.push(w.slice(0, i) + w.slice(i + 1));
	}
	for (const end of ["ta", "tä"]) if (w.endsWith(end) && /[aä]$/.test(s)) v.push(s + last(s));
	v.push(...swapped(w, LONG));
	return [...v, ...INSIDE.flatMap((x) => inside(w, x))];
}

/** today gives an old word, in lower case, as it is written now. */
export function today(ix: Index, old: string): string {
	if (Object.hasOwn(FIXED, old)) return FIXED[old];
	const w = old.replaceAll("w", "v").replaceAll("'", "") + (old.endsWith("'") ? "'" : "");
	const isKnown = (w: string) => resolve(ix, w).length > 0 || isComparative(ix, w);
	if (isKnown(w)) return w;
	const bare = w.slice(0, -2);
	if (w.endsWith("ki") && runes(bare) >= 4) {
		const now = today(ix, bare);
		if (isKnown(now)) return `${now}kin`;
	}
	const some = variants(ix, w);
	const found = some.find(isKnown);
	if (found !== undefined || runes(w) < 5) return found ?? w;
	for (const x of some) {
		const more = variants(ix, x).find(isKnown);
		if (more !== undefined) return more;
	}
	return w;
}

/**
 * modernise spells each word as it is written now. If careful, it changes only
 * words without apostrophes that the dictionary lacks, and only into ones it
 * has, so mostly modern text keeps its names and elisions.
 */
export function modernise(ix: Index, text: string, isCareful: boolean): string {
	return text.replace(/\p{Alphabetic}[\p{Alphabetic}']*/gu, (w) => {
		const lower = w.toLowerCase();
		const now = today(ix, lower);
		if (isCareful && (w.includes("'") || resolve(ix, lower).length || !resolve(ix, now).length)) return w;
		return startsUpper(w) ? upperFirst(now) : now;
	});
}
