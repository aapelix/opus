/** Cuts the words of the dictionary into syllables. */

import { ABBR, syllables as syllablesOf, type Index } from "./engine.ts";
import { norm, runes, take, unique } from "./text.ts";

/** Syllables are those of a word, and head is how many of them its last part has. */
export interface Syllables {
	parts: string[];
	head: number;
}

const inOrder = (v: number[]) => unique(v).sort((a, b) => a - b);

/** seams gives where the parts of a compound start. */
function seams(ix: Index, word: string, id: number, depth = 0): number[] {
	const out: number[] = [];
	if (depth >= 4) return out;
	const parts = ix.parts(id);
	const { cut } = ix.rec(id);
	if (!parts.length) {
		if (!cut) return out;
		let head = cut;
		for (let i = 1; i < cut && head === cut; i++) if (runes(word.slice(i)) > 4 && ix.byLemma(word.slice(i)).length) head = i;
		out.push(head);
	}
	let at = 0;
	for (const p of parts) {
		while (word[at] === "-") at++;
		if (!norm(word.slice(at)).startsWith(p.surface)) break;
		const part = take(word.slice(at), runes(p.surface));
		out.push(at);
		const [stem, own] = [norm(p.lemma), norm(part)];
		const [inner] = ix.byLemma(p.lemma);
		if (inner !== undefined) {
			const same = (s: number) => s <= part.length && own.slice(0, s) === stem.slice(0, s);
			for (const s of seams(ix, stem, inner, depth + 1)) if (same(s)) out.push(at + s);
		}
		at += part.length;
	}
	return inOrder(out.filter((s) => s > 0 && s < word.length));
}

/** of gives the syllables of an entry. Those of an abbreviation can't be told. */
export function of(ix: Index, id: number): Syllables | undefined {
	const r = ix.rec(id);
	const word = r.lemma.replace(/[\u2010\u2011]/g, "-");
	if (r.pos & ABBR || /[^\p{Alphabetic}\-'’ ]/u.test(word)) return;
	const cuts = word === r.lemma ? seams(ix, word, id) : [];
	for (const m of word.matchAll(/[- ]/g)) cuts.push(m.index + 1);
	const all = inOrder([0, ...cuts, word.length]);
	const parts = all.slice(1).map((to, i) => syllablesOf(word.slice(all[i], to)));
	return { parts: parts.flat(), head: parts[parts.length - 1]?.length ?? 0 };
}
