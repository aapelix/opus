/** The English of each word, from the English Wiktionary: en.jsonl. */

export interface English {
	word: string;
	/** pos is the class of the word in Finnish. */
	pos: string;
	/** ipa tells how the word is said. */
	ipa?: string;
	/** senses under another are sub. Each of the examples is in Finnish and in English. */
	senses: { text: string; sub?: boolean; examples?: [string, string][] }[];
}
