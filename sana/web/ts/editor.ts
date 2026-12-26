/** Finds what else could be said, in a worker of the editor's page. The text isn't sent anywhere. */

import { Editor, type Found } from "../../../engine/src/editor.ts";
import type { Mark } from "../../../engine/src/thesaurus.ts";
import { load, type Files, type Loading } from "./load.ts";

/** Ask is a text and the place in it where the caret is, if it is there. */
export interface Ask {
	text: string;
	at?: number;
}

/** Told is what the page hears. What is found has the ask it is for. */
export type Told = Loading | { ask: Ask; marks: Mark[]; found?: Found };

const tell = (told: Told) => postMessage(told);

let editor: Promise<Editor> | undefined;
let last = "";
let marks: Mark[] = [];

/** The first message tells where the dictionary is, and the rest are asks. */
globalThis.onmessage = async ({ data }: MessageEvent<Files | Ask>) => {
	try {
		if ("files" in data) return void (await (editor = load(data, tell).then((files) => new Editor(files))));
		const { text, at } = data;
		const e = await editor!;
		if (text !== last) [last, marks] = [text, e.marks(text)];
		tell({ ask: data, marks, found: at === undefined ? undefined : e.at(text, at) });
	} catch (error) {
		console.error("Could not look at the text.", error);
		tell({ failed: true });
	}
};
