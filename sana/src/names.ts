/** Finds the words that are written with a capital, for the proofreader. */

import { each, spans, type Span } from "./each.ts";
import { isOld, isVerb, plainForms, spec, type Index, type Rec, type Spec } from "./engine.ts";
import { Examples, type Rows } from "./examples.ts";
import { digest, text } from "./files.ts";
import { lines, norm, order, runes, spaced, startsUpper, words } from "./text.ts";

/** sections gives the lists of names. */
export function sections(): [string, string[]][] {
	return text("names")
		.split("\n[")
		.slice(1)
		.map((s) => {
			const at = s.indexOf("]");
			return [s.slice(0, at), spaced(s.slice(at + 1))];
		});
}

/**
 * Written tells how the examples write a word, but not at the start of a
 * sentence: how many times small, and in which sources with a capital.
 */
interface Written {
	small: number;
	big: Set<number>;
}

type All = Map<string, Written>;

/** isName is true if at least so many sources write the word with a capital, each for so many times that it is small. */
const isName = (n: Written, least: number, times: number) => n.big.size >= least && n.small * times <= n.big.size;

export function count({ ex, parts }: { ex: Rows; parts: Span[] }) {
	const all = new Examples(ex);
	return (i: number): All => {
		const out: All = new Map();
		for (const { text, source } of all.all(...parts[i])) {
			const from = digest(source);
			let last: number | undefined;
			for (const [at, to] of words(text)) {
				// A sentence may start after anything but a space, and ** is around a word.
				if (last !== undefined && /^[ *]*$/.test(text.slice(last, at))) {
					const w = text.slice(at, to);
					const key = norm(w);
					let of = out.get(key);
					if (!of) out.set(key, (of = { small: 0, big: new Set() }));
					if (startsUpper(w)) of.big.add(from);
					else of.small++;
				}
				last = to;
			}
		}
		return out;
	};
}

async function written(ex: Examples): Promise<All> {
	const parts = spans(ex.n);
	const all: All = new Map();
	for (const part of await each(import.meta.url, count, { ex: ex.bare, parts }, parts.length)) {
		for (const [w, n] of part) {
			const sum = all.get(w);
			if (!sum) {
				all.set(w, n);
				continue;
			}
			sum.small += n.small;
			for (const x of n.big) sum.big.add(x);
		}
	}
	return all;
}

const isVowel = (c?: string) => !!c && "aeiouyäöå".includes(c);

/** guess tells how a name inflects by its end. */
function guess(name: string): Spec {
	const [z, y, x] = Array.from(name).reverse();
	const av = y === x && isVowel(z) ? ({ k: "A", p: "B", t: "C" }[y] ?? "") : "";
	const tn = () => {
		if (name.endsWith("nen")) return 38;
		if (z === "s") return 39;
		if (!isVowel(z)) return 5;
		if (z === y) return 17;
		if (z === "o" && isVowel(y)) return 3;
		return { a: 10, ä: 10, i: 5, e: 8 }[z] ?? 1;
	};
	return spec(tn(), av);
}

/** formsOf inflects a name in lower case: as the entry it has, as the word it ends in, like "rovaniemi", or as its last letters tell. */
function formsOf(ix: Index, name: string): string[] {
	let [cut, how] = [0, guess(name)];
	for (let i = 0; i === 0 || runes(name.slice(i)) > 3; i++) {
		const typed = ix
			.byLemma(name.slice(i))
			.map((id) => ix.rec(id).specs[0])
			.find((s) => s.tn >= 1 && s.tn < 50);
		if (!typed) continue;
		[cut, how] = [i, typed];
		break;
	}
	return plainForms(name.slice(cut), how)
		.all()
		.map((x) => name.slice(0, cut) + x);
}

/** names gives the forms of names in lower case. One that is also a word of today is there only if the examples hardly ever write it small. */
export async function names(ix: Index, ex: Examples): Promise<string[]> {
	const seen = await written(ex);
	const today = (w: string): Rec[] =>
		ix
			.analyse(w)
			.map((a) => ix.rec(a.id))
			.filter((r) => !isOld(r.source) && !startsUpper(r.lemma));
	const out = new Set<string>();
	const places = lines(text("places"))
		.filter((l) => !l.startsWith("#"))
		.flatMap(spaced);
	for (const [kind, all] of [...sections(), ["paikka", places] as const]) {
		// "Kalliomäki" is a surname and a hill.
		const place = kind === "kunta" || kind === "paikka";
		for (const w of all.flatMap((n) => formsOf(ix, norm(n)))) {
			const n = seen.get(w);
			if (!today(w).length && (!n || isName(n, 0, 1)) && (place || !ix.isCompound(w))) out.add(w);
		}
	}
	for (const [w, n] of seen) {
		if (!isName(n, 2, 5) || w.includes("-")) continue;
		const all = today(w);
		if (!all.length || (isName(n, 8, 50) && !all.some(isVerb))) out.add(w);
	}
	return [...out].filter((w) => runes(w) > 2).sort(order);
}
