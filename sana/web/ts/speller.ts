/**
 * Checks spelling in a worker of the proofreader's page, with the engine and
 * the dictionary in the browser. The text isn't sent anywhere.
 */

import { Speller, type Issue } from "../../../engine/src/spell.ts";

/** Told is what the page hears: how much of the dictionary has come in percent, or the issues of a text. */
export type Told = { loaded: number } | { issues: Issue[] } | { failed: true };

/** Files tells where the dictionary is, and its size in bytes. */
interface Files {
	words: string;
	size: number;
}

const tell = (told: Told) => postMessage(told);

/** counted counts what comes in tens of percents, as screen readers read each out. */
function counted(size: number) {
	let [got, told] = [0, 0];
	return new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
		transform(part, to) {
			got += part.length;
			const now = 10 * Math.floor((10 * got) / size);
			if (now > told) tell({ loaded: (told = now) });
			to.enqueue(part);
		},
	});
}

async function start({ words, size }: Files): Promise<Speller> {
	const res = await fetch(words);
	if (!res.ok) throw new Error(`${words}: HTTP ${res.status}`);
	const all = res.body!.pipeThrough(counted(size)).pipeThrough(new DecompressionStream("gzip"));
	return new Speller(new Uint8Array(await new Response(all).arrayBuffer()));
}

/** The first message tells where the dictionary is, and the rest are texts. */
let speller: Promise<Speller> | undefined;
globalThis.onmessage = async ({ data }: MessageEvent<Files | string>) => {
	try {
		if (typeof data !== "string") await (speller = start(data));
		else tell({ issues: (await speller!).check(data) });
	} catch (error) {
		console.error("Could not check the spelling.", error);
		tell({ failed: true });
	}
};
