/** Tells what else could be said in a text. It runs in a browser. */

import { unpacked } from "./data.ts";
import { Index } from "./dict.ts";
import { edits, type Edit } from "./edit.ts";
import { sentences, words } from "./text.ts";
import { marks, suggest, type Book, type Mark, type Suggestions } from "./thesaurus.ts";
import { Defs, Words } from "./words.ts";

interface Place {
	start: number;
	end: number;
}

/** Found is what could be said for the sentence at a place in a text, and for the word there. */
export interface Found {
	sentence: Place & { edits: Edit[] };
	word?: Place & Suggestions;
}

export class Editor {
	private book: Book;

	/** The files are spell.bin and edit.bin. */
	constructor([spell, edit]: Uint8Array[]) {
		const [entries, postings, forms] = unpacked(spell, 4);
		const [said, first] = unpacked(edit, 2);
		const ix = new Index([entries, postings, forms, new Uint8Array()]);
		this.book = { ix, words: new Words(said, ix.n), defs: new Defs(first) };
	}

	marks(text: string): Mark[] {
		return marks(this.book, text);
	}

	at(text: string, place: number): Found | undefined {
		const sentence = sentenceAt(text, place);
		if (!sentence) return;
		const { start, end } = sentence;
		const said = text.slice(start, end);
		const span = words(said).find(([from, to]) => start + from <= place && place <= start + to);
		return {
			sentence: { start, end, edits: edits(this.book.ix, this.book.words, said) },
			word: span && { start: start + span[0], end: start + span[1], ...suggest(this.book, said, said.slice(...span)) },
		};
	}
}

/** sentenceAt finds the sentence at a place, without the space around it. */
function sentenceAt(text: string, place: number): Place | undefined {
	let from = 0;
	for (const s of sentences(text)) {
		const to = from + s.length;
		if (place < to || to === text.length) {
			const start = from + s.length - s.trimStart().length;
			return s.trim() ? { start, end: start + s.trim().length } : undefined;
		}
		from = to;
	}
}
