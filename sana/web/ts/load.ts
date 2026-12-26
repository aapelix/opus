/** What the pages that work in the browser share: their workers get the dictionary with this. */

/** Files tells where the files are, and how many bytes they are together. */
export interface Files {
	files: string[];
	size: number;
}

/** Loading tells how much of the files has come in percent. */
export type Loading = { loaded: number } | { failed: true };

/** load tells in tens of percents how much has come, as screen readers read each out. */
export async function load({ files, size }: Files, tell: (told: Loading) => void): Promise<Uint8Array[]> {
	let [got, told] = [0, 0];
	const count = () =>
		new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
			transform(part, to) {
				got += part.length;
				const now = 10 * Math.floor((10 * got) / size);
				if (now > told) tell({ loaded: (told = now) });
				to.enqueue(part);
			},
		});
	const get = async (file: string) => {
		const res = await fetch(file);
		if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
		const all = res.body!.pipeThrough(count()).pipeThrough(new DecompressionStream("gzip"));
		return new Uint8Array(await new Response(all).arrayBuffer());
	};
	return Promise.all(files.map(get));
}
