/** The synonyms of each word, from FinnWordNet: synonyms.jsonl. */

import { ADJ, ADV, SUBST, VERB } from "./engine.ts";
import { add, norm, sum, unique } from "./text.ts";

/** Synonyms are words that mean the same, with what that is in English. */
export interface Synonyms {
	pos: "n" | "a" | "v" | "r";
	en: string[];
	words: string[];
}

const POS = { n: SUBST, a: ADJ, v: VERB, r: ADV };

/** synonymsOf gives each synonym of a word once, those that share most of its meanings first. pos is the classes of the word. */
export function synonymsOf(word: string, pos: number, all: Synonyms[]): Synonyms[] {
	const own = norm(word);
	const fits = all.filter((s) => POS[s.pos] & pos).map((s) => ({ ...s, words: unique(s.words).filter((w) => norm(w) !== own) }));
	const shared = new Map<string, number>();
	for (const w of fits.flatMap((s) => s.words)) add(shared, w);
	const closest = (s: Synonyms) => Math.max(...s.words.map((w) => shared.get(w)!));
	const total = (s: Synonyms) => sum(s.words.map((w) => shared.get(w)!));
	const shown = new Set<string>();
	return fits
		.sort((a, b) => closest(b) - closest(a) || total(b) - total(a))
		.map((s) => {
			const words = s.words.filter((w) => !shown.has(w)).sort((a, b) => shared.get(b)! - shared.get(a)!);
			for (const w of words) shown.add(w);
			return { ...s, words };
		})
		.filter((s) => s.words.length);
}
