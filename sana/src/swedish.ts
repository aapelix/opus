/** The Swedish of each word, from the Suomi–ruotsi-suursanakirja: sv.jsonl. */

import type { Text } from "./etym.ts";
import { parsed, type Shared } from "./files.ts";
import { group, norm, unique } from "./text.ts";

export interface Pair {
	fi: Text[];
	sv: Text[];
}

export interface Swedish {
	id: string;
	words: string[];
	senses: { text: Text[]; examples: Pair[] }[];
	/** see has the words that say more. */
	see: string[];
}

/** byWord gives the articles on each word. */
export function byWord(file: Shared): Map<string, Swedish[]> {
	const out = new Map<string, Swedish[]>();
	for (const a of parsed<Swedish>(file)) for (const w of unique(a.words.map(norm))) group(out, w, a);
	return out;
}
