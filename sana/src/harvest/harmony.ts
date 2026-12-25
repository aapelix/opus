/** Learns which words take other vowels than their letters suggest. */

import { formsWith, harmony as takesBack, indexOf, isBack, openDict, type Index } from "../engine.ts";
import { lines, read } from "../files.ts";
import { add, bytes, hasUpper, norm, pieces, range, runes, sorted } from "../text.ts";

function countWords(files: string[]): Map<string, number> {
	const out = new Map<string, number>();
	for (const line of files.flatMap((f) => [...lines(read(f))])) {
		let text: unknown;
		try {
			text = JSON.parse(line).text;
		} catch {
			continue;
		}
		if (typeof text !== "string") continue;
		for (const w of pieces(text, /[^\p{Alphabetic}']+/u)) if (runes(w) > 3) add(out, w.toLowerCase());
	}
	return out;
}

/** isSameButVowels is true of forms that differ by harmony alone. */
function isSameButVowels(x: string, y: string): boolean {
	const front = (s: string) => s.replace(/[aou]/g, (c) => ({ a: "ä", o: "ö", u: "y" })[c]!);
	return x !== y && front(x) === front(y);
}

/** Learned is whether a word takes back vowels, how often they are used, and how often the others. */
type Learned = [boolean, number, number];

/** harmony prints the words that texts use with the other vowels, and those that end in one. */
export function harmony(dir: string, files: string[]): void {
	const ix = indexOf(openDict(dir));
	const counts = countWords(files);
	const count = (s: string) => counts.get(norm(s)) ?? 0;
	const learned = new Map<string, Learned>();
	const done = new Set<string>();
	const unseen: string[] = [];
	for (const [id, { lemma, cut, specs }] of ix.all()) {
		const head = lemma.slice(cut);
		const isCompound = cut > 0 && isBack(lemma) !== takesBack(head);
		const front = isCompound ? lemma.slice(0, cut) : "";
		const guess = isCompound ? takesBack(head) : isBack(head);
		const key = front + head;
		if (hasUpper(head) || done.has(key)) continue;
		done.add(key);
		if (!guess && /[äö]/.test(head)) continue;
		let [so, other, forms] = [0, 0, 0];
		for (const s of specs.filter((s) => s.tn >= 1 && s.tn < 99)) {
			const [a, b] = [guess, !guess].map((back) => formsWith(front, head, s, back).texts);
			for (const i of range(0, Math.min(a.length, b.length))) {
				if (!isSameButVowels(a[i], b[i]) || ix.lookup(b[i]).some((o) => o !== id)) continue;
				const n = count(b[i]);
				so += count(a[i]);
				other += n;
				forms += Number(n > 0);
			}
		}
		if (forms >= 2 && other > 3 * so) learned.set(key, [!guess, other, so]);
		else if (guess && !so && !isCompound) unseen.push(key);
	}
	const tails = sorted(learned).flatMap(([w, [isBack]]) => (isBack ? [] : (tailOf(ix, w) ?? [])));
	for (const w of unseen) {
		const tail = tails.find((t) => w.endsWith(t));
		if (tail && runes(w) - runes(tail) >= 3 && !learned.has(w)) learned.set(w, [false, 0, 0]);
	}
	for (const [word, [isBack, so, other]] of sorted(learned)) {
		console.log(`${word} ${isBack ? "a" : "ä"}`);
		console.error(`${word}: ${so} against ${other}`);
	}
}

/** tailOf gives the last word of a compound, if its vowels tell nothing. */
function tailOf(ix: Index, w: string): string | undefined {
	const at = range(0, w.length).find((i) => {
		const [front, tail] = [w.slice(0, i), w.slice(i)];
		return bytes(front) >= 3 && runes(tail) >= 4 && !/[aouäöy]/.test(tail) && ix.byLemma(tail).length && ix.lookup(front).length;
	});
	return at === undefined ? undefined : w.slice(at);
}
