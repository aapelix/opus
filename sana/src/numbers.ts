/** Fills in the page of statistics. */

import { esc, link, spaced } from "../../engine/src/out.ts";
import { isVowel, type Counts, type Stats } from "./stats.ts";
import { sum } from "./text.ts";

/** decimal writes one decimal and a comma, as Finnish does. */
function decimal(n: number): string {
	return n.toFixed(1).replace(".", ",");
}

const ratio = (n: number, of: number) => (of ? n / of : 0);

/** percent writes a share. One too small to show is "< 0,1 %". */
function percent(n: number, total: number): string {
	const p = 100 * ratio(n, total);
	return p > 0 && p < 0.05 ? "< 0,1 %" : `${decimal(p)} %`;
}

/** Label writes the label of a bar. */
type Label = (k: string) => string;

const plain: Label = (k) => `<span class="k">${esc(k)}</span> `;
const linked: Label = (k) => `${link(k, '" class="k">')} `;
const letter: Label = (k) => (isVowel(k) ? `<b class="k">${esc(k)}</b> ` : plain(k));

function bars(kind: string, counts: Counts, label: Label, value: (n: number) => string): string {
	const most = Math.max(0, ...counts.map((c) => c[1]));
	const bar = ([k, n]: [string, number]) => {
		const width = (100 * ratio(n, most)).toFixed(2);
		const track = `<span class="track"><span class="fill" style="--w:${width}%"></span></span>`;
		return `<li title="${spaced(n)}">${label(k)}${track} <span class="v">${esc(value(n))}</span></li>`;
	};
	return `<ol class="${kind}">${counts.map(bar).join("")}</ol>`;
}

/** columns draws one for each length, from the first one used. */
function columns(lengths: number[], unit: string): string {
	const [total, most] = [sum(lengths), Math.max(...lengths)];
	const from = Math.max(
		0,
		lengths.findIndex((n) => n > 0),
	);
	const used = lengths.slice(from);
	const end = used.length - 1;
	const column = (count: number, i: number) => {
		const label = `${from + i}${i === end ? "+" : ""}`;
		const title = esc(`${label} ${unit}: ${percent(count, total)}`);
		const height = (100 * ratio(count, most)).toFixed(2);
		const shown = i === 0 || i === end || (i + 1) % 5 === 0;
		const key = shown ? `<span class="k" aria-hidden="true">${label}</span>` : "";
		return `<li title="${title}" aria-label="${title}"><span class="fill" style="--h:${height}%"></span> ${key}</li>`;
	};
	return `<figure class="columns"><ol style="--n:${used.length}">${used.map(column).join("")}</ol><figcaption>${unit}</figcaption></figure>`;
}

const HARMONY = ["Vain takavokaaleja (a, o, u)", "Vain etuvokaaleja (ä, ö, y)", "Vain e ja i", "Sekä taka- että etuvokaaleja"];

/** Numbers is what the page of numbers needs. */
export type Numbers = ReturnType<typeof slots>;

/** slots gives the parts of the page of numbers. */
export function slots(x: Stats) {
	const { sentences, words, chars } = x.all;
	const letters = sum(x.letter.map((c) => c[1]));
	const vowels = ratio(sum(x.letter.filter((c) => isVowel(c[0])).map((c) => c[1])), letters);
	const share = (of: number) => (n: number) => percent(n, of);
	const hundred = (n: number) => (n * 2000 < words ? "< 0,1" : decimal(100 * ratio(n, words)));
	const consonant = x.letter.find((c) => !isVowel(c[0]))!;
	const rarest = x.letter.findLast((c) => c[1] > 0)!;
	const tiles = [
		["Yleisin kirjain", x.letter[0][0], `${percent(x.letter[0][1], letters)} kirjaimista`],
		["Yleisin konsonantti", consonant[0], `${percent(consonant[1], letters)} kirjaimista`],
		["Harvinaisin kirjain", rarest[0], `${spaced(rarest[1])} kertaa`],
		["Vokaaleja", `${decimal(100 * vowels)} %`, "kaikista kirjaimista"],
		["Sanan pituus", decimal(ratio(chars, words)), "kirjainta keskimäärin"],
		["Lauseen pituus", decimal(ratio(words, sentences)), "sanaa keskimäärin"],
		["Yleisin sana", x.word[0][0], `${percent(x.word[0][1], words)} sanoista`],
		["Sanakirjan sana", decimal(ratio(x.lemmaChars, x.lemmas)), "kirjainta keskimäärin"],
	];
	const sources = x.sources.map(([name, s]) => {
		const cells = [spaced(s.sentences), decimal(ratio(s.words, s.sentences)), decimal(ratio(s.chars, s.words))];
		return `<tr><th scope="row">${name}</th>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
	});
	return {
		sentences: spaced(sentences),
		tokens: spaced(words),
		lemmas: spaced(x.lemmas),
		tiles: tiles.map(([label, value, note]) => `<div><dt>${label}</dt><dd class="big">${value}</dd><dd>${esc(note)}</dd></div>`).join(""),
		letters: bars("bars letters", x.letter, letter, share(letters)),
		words: bars("bars", x.word, linked, share(words)),
		firsts: bars("bars", x.first, linked, share(sentences)),
		ends: bars("bars", x.end, plain, share(words)),
		starts: bars("bars", x.start.slice(0, 20), plain, share(x.lemmas)),
		wordLengths: columns(x.wordLengths, "kirjainta"),
		lemmaLengths: columns(x.lemmaLengths, "kirjainta"),
		sentenceLengths: columns(x.sentenceLengths, "sanaa"),
		doubles: bars("bars", x.double, plain, hundred),
		pairs: bars("bars", x.pair, plain, hundred),
		harmony: bars(
			"bars wide",
			x.harmony.map((n, i) => [HARMONY[i], n]),
			plain,
			share(x.lemmas),
		),
		sources: sources.join(""),
		records: x.records
			.map((r) => `<div><dt>${r.name}</dt><dd>${link(r.word)} <span class="chip">${r.n} ${r.unit}</span></dd></div>`)
			.join(""),
		// The page's script compares a text with these.
		finnish: [
			ratio(chars, words).toFixed(3),
			ratio(words, sentences).toFixed(3),
			vowels.toFixed(4),
			ratio(x.lemmaChars, x.lemmas).toFixed(3),
			x.letter[0][0],
			x.word[0][0],
			x.start[0][0],
		].join(" "),
	};
}
