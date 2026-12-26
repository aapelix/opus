/** Omat luvut: the numbers of the user's own text and own words, next to the numbers of Finnish that the page was built with. */

import { $, el, make } from "./dom.ts";
import { area, keep } from "./write.ts";

type Row = [label: string, mine: string, finnish: string];

const VOWELS = "aeiouyäöå";
const LETTERS = "abcdefghijklmnopqrstuvwxyzåäö";
const [wordLen, sentenceLen, vowelShare, lemmaLen, topLetter, topWord, topStart] = $(".own-stats").dataset.finnish!.split(" ");
const fi = (n: number) => n.toLocaleString("fi-FI", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const share = (n: number) => `${fi(100 * n)} %`;

const words = (text: string) =>
	text
		.toLowerCase()
		.split(/[^\p{L}\p{M}-]+/u)
		.map((w) => w.replace(/^-+|-+$/g, ""))
		.filter(Boolean);

/** top gives the most common of a list, or a dash when nothing comes twice. */
function top(list: string[]): string {
	const n = new Map<string, number>();
	for (const x of list) n.set(x, (n.get(x) ?? 0) + 1);
	let best = "";
	for (const [k, v] of n) if (v > (n.get(best) ?? 1)) best = k;
	return best || "–";
}

const longest = (ws: string[]) => ws.reduce((a, w) => (w.length > a.length ? w : a), "");
const average = (ws: string[]) => ws.reduce((n, w) => n + [...w].length, 0) / ws.length;

function fill(table: Element, rows: Row[]): void {
	const cells = rows.map(([label, ...both]) => make("tr", {}, make("th", { scope: "row" }, label), ...both.map((s) => make("td", {}, s))));
	$("tbody", table).replaceChildren(...cells);
}

function ofText(): void {
	const ws = words(area.value);
	const table = el("text-stats");
	table.hidden = !ws.length;
	if (!ws.length) return;
	const sentences = area.value.split(/[.!?]+(?=\s|$)/).filter((s) => words(s).length).length || 1;
	const letters = [...ws.join("")].filter((c) => LETTERS.includes(c));
	const vowels = letters.filter((c) => VOWELS.includes(c)).length;
	fill(table, [
		["Sanoja", `${ws.length}`, "–"],
		["Lauseita", `${sentences}`, "–"],
		["Sanan pituus", fi(average(ws)), fi(+wordLen)],
		["Lauseen pituus", fi(ws.length / sentences), fi(+sentenceLen)],
		["Vokaaleja", share(vowels / (letters.length || 1)), share(+vowelShare)],
		["Yleisin kirjain", top(letters), topLetter],
		["Yleisin sana", top(ws), topWord],
		["Pisin sana", longest(ws), "–"],
	]);
}

function ofWords(): void {
	const box = el("word-stats");
	const [looked, kept] = (["history", "saved"] as const).map((kind) => mine.words(kind).map((x) => x.word.toLowerCase()));
	const ws = [...new Set([...looked, ...kept])];
	box.hidden = !ws.length;
	if (!ws.length) return;
	fill($("table", box), [
		["Katsottuja", `${looked.length}`, "–"],
		["Tallennettuja", `${kept.length}`, "–"],
		["Sanan pituus", fi(average(ws)), fi(+lemmaLen)],
		["Yleisin alkukirjain", top(ws.map((w) => [...w][0])), topStart],
		["Pisin sana", longest(ws), "–"],
	]);
}

area.addEventListener("input", () => {
	keep();
	ofText();
});
window.addEventListener("mine", ofWords);
ofText();
ofWords();
