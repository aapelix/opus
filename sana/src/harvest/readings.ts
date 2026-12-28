/** Shows from which dictionary the words of texts are read. */

import { KOTUS, VKS, indexOf, openDict } from "../engine.ts";
import { parsed, read } from "../files.ts";
import { add, order, sum, tokens } from "../text.ts";

/** Counted is how many times a word is read, the word and what is said of it. */
type Counted = [number, string, string];

function top(v: Counted[], n: number): Counted[] {
	return v.sort((a, b) => b[0] - a[0] || order(b[1], a[1]) || order(b[2], a[2])).slice(0, n);
}

const share = (n: number, of: number) => ((100 * n) / of).toFixed(2);

export function readings(dir: string, files: string[]): void {
	const ix = indexOf(openDict(dir));
	const counts = new Map<string, number>();
	for (const file of files) for (const { text } of parsed<{ text: string }>(read(file))) for (const t of tokens(text)) add(counts, t);

	const lemmas = (ids: number[]) => ids.map((id) => ix.rec(id).lemma).join(",");
	const old: Counted[] = [];
	/** The words that only Kotus has, those that only the others have and those of both. */
	const [kotus, extra, both]: Counted[][] = [[], [], []];
	const bySource = [0, 0, 0, 0];
	for (const [t, n] of counts) {
		const all = ix.lookupAll(t);
		const own = all.filter((id) => ix.rec(id).source === KOTUS);
		const others = all.filter((id) => ix.rec(id).source !== KOTUS);
		if (own.length && others.length) both.push([n, t, `${lemmas(own)} | ${lemmas(others)}`]);
		else if (own.length) kotus.push([n, t, ""]);
		else if (others.length) extra.push([n, t, lemmas(others)]);
		const [first] = ix.lookup(t);
		const source = first === undefined ? 3 : Math.min(ix.rec(first).source, 2);
		bySource[source] += n;
		if (source === VKS) old.push([n, t, ""]);
	}
	const [ofKotus, wikt, vks, none] = bySource.map((n) => share(n, sum(bySource)));
	console.log(`read by text analysis as Kotus ${ofKotus}%, Wiktionary ${wikt}%, VKS/SMS ${vks}%, unknown ${none}% of tokens`);
	const most = top(old, 40).map(([n, t]) => `${t} ${n}`);
	console.log(`most frequent read as VKS/SMS words: ${most.join(", ")}`);
	const all = { "Kotus only": kotus, "extra only": extra, both };
	const tokensOf = (v: Counted[]) => sum(v.map((x) => x[0]));
	const known = sum(Object.values(all).map(tokensOf));
	for (const [name, v] of Object.entries(all)) {
		console.log(`${name}: ${v.length} types, ${tokensOf(v)} tokens (${share(tokensOf(v), known)}% of known tokens)`);
	}
	for (const [title, v] of Object.entries({ "both (Kotus | extra)": both, "extra only": extra })) {
		console.log(`\nmost frequent, ${title}:`);
		for (const [n, t, l] of top(v, 60)) console.log(`${String(n).padStart(8)} ${t}: ${l}`);
	}
}
