/** The Swedish of each word, from the Suomi–ruotsi-suursanakirja: sv.jsonl. */

import type { Text } from "./etym.ts";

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
