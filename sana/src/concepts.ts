/** The concepts of YSO, the General Finnish Ontology: yso.jsonl. */

export interface Concept {
	id: string;
	/** name may have a note in parentheses, as those of the others may. */
	name: string;
	/** other has names that lead to the concept, though they may mean only a part of it. */
	other?: string[];
	sv?: string[];
	en?: string[];
	text?: string;
	wider?: string[];
	narrower?: string[];
	related?: string[];
}

/** bare takes the note in parentheses off a name. */
export const bare = (name: string) => name.replace(/ \([^)]*\)$/, "");

/** namesOf gives the words that lead to a concept, its own first. */
export const namesOf = (c: Concept) => [c.name, ...(c.other ?? [])].map(bare);
