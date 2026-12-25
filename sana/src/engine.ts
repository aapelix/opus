/** What sana takes of the engine: the word index and inflection. */

import { Index, type Files } from "../../engine/src/dict.ts";
import { read, type Shared } from "./files.ts";

export * from "../../engine/src/dict.ts";
export * from "../../engine/src/morph.ts";

/** Dict is the files of the word index. */
export type Dict = Shared[];

export const DICT = ["entries.bin", "postings.bin", "forms.fst", "lemmas.fst"];
/** KEPT is how many answers of each kind an index remembers, as sana asks much more than the site. */
const KEPT = 1 << 15;

export function openDict(dir: string): Dict {
	return DICT.map((name) => read(`${dir}/${name}`));
}

export function indexOf(dict: Dict): Index {
	return new Index(dict.map((file) => new Uint8Array(file)) as Files, KEPT);
}
