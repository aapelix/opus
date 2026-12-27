/** Chance, and the sentences made up by it. */

import { TEXT_MAX } from "./protocol.ts";
import ideaRows from "../text/ideas.txt" with { type: "text" };

/** Random gives a number from 0 up to 1. */
export type Random = () => number;

/** parts reads a file that has headings in brackets. */
export const parts = (text: string) => text.split(/^\[.*\]\n/m).slice(1).map((part) => part.trim());

const [HOW, WHO, WHAT, WHERE, WHY] = parts(ideaRows).map((part) => part.split(/, |\n/));
/** ODD is how often who it is about is of some kind. */
const ODD = 0.45;
/** REASON is how often it tells why, and not where. */
const REASON = 0.3;

export const pick = <T>(all: readonly T[], random: Random): T => all[Math.floor(random() * all.length)];

export function shuffled<T>(all: readonly T[], random: Random): T[] {
	const out = [...all];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

/** idea makes up a sentence that is short enough to send. */
export function idea(random: Random): string {
	const one = (part: string[]) => pick(part, random);
	const who = random() < ODD ? `${one(HOW)} ${one(WHO)}` : one(WHO);
	const s = `${who} ${one(WHAT)}${random() < REASON ? `, ${one(WHY)}` : ` ${one(WHERE)}`}`;
	return s.length > TEXT_MAX ? idea(random) : s[0].toUpperCase() + s.slice(1);
}
