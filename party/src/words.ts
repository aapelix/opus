/** The words of the games, and how a guess compares to a word. */

import drawRows from "../text/draw.txt" with { type: "text" };
import topicRows from "../text/topics.txt" with { type: "text" };
import traitRows from "../text/traits.txt" with { type: "text" };
import { parts } from "./ideas.ts";

const listed = (line: string) => line.split(", ");

/** rowsOf reads the topics of a file, with a line of words for each level. */
const rowsOf = (text: string) =>
	text
		.trim()
		.split(/^\[/m)
		.filter(Boolean)
		.map((part): [string, string[][]] => {
			const [topic, words] = part.trim().split("]\n");
			return [topic, words.split("\n").map(listed)];
		});

const ROWS = rowsOf(topicRows);

/** TOPICS has the words of Valesaukko by their topic: those that are drawn elsewhere too, and what things have in common. */
export const TOPICS = [...ROWS, ...rowsOf(traitRows)].map(([topic, levels]): [string, string[]] => [topic, levels.flat()]);

/** DRAWN has the words to draw, by how hard they are: those of the topics, and those that have none. */
export const DRAWN = parts(drawRows).map((part, level) => [...ROWS.flatMap(([, levels]) => levels[level] ?? []), ...part.split("\n").flatMap(listed)]);

/** plain leaves out what does not matter in a guess. */
export const plain = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** edits counts the letters to change, add or leave out to get from a word to another. */
export function edits(a: string, b: string): number {
	let row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const next = [i];
		for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1])));
		row = next;
	}
	return row[b.length];
}

/** isNear is true of a guess that is almost right. */
export function isNear(guess: string, word: string): boolean {
	const [a, b] = [plain(guess), plain(word)];
	if (b.length < 4 || a.length < 3) return false;
	return edits(a, b) <= (b.length > 7 ? 2 : 1) || (a.length > 3 && a.length < b.length && (b.startsWith(a) || b.endsWith(a)));
}
