/**
 * Checks a text in a worker of the proofreader's page, with the engine and
 * the dictionary in the browser. The text isn't sent anywhere.
 */

import { Proofreader } from "../../../engine/src/proof.ts";
import type { Issue } from "../../../engine/src/spell.ts";
import { load, type Files, type Loading } from "./load.ts";

/** Told is what the page hears. */
export type Told = Loading | { issues: Issue[] };

const tell = (told: Told) => postMessage(told);

/** The first message tells where the dictionary is, and the rest are texts. */
let speller: Promise<Proofreader> | undefined;
globalThis.onmessage = async ({ data }: MessageEvent<Files | string>) => {
	try {
		if (typeof data !== "string") await (speller = load(data, tell).then(([b]) => new Proofreader(b)));
		else tell({ issues: (await speller!).proof(data) });
	} catch (error) {
		console.error("Could not check the text.", error);
		tell({ failed: true });
	}
};
