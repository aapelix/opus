/** The live engine: it answers the queries that the site's pages, which are made ahead, can't. */

import { Blob, Pager, type Load } from "./blob.ts";
import { Browse } from "./browse.ts";
import { Examples } from "./corpus.ts";
import { Index } from "./dict.ts";
import { Hints } from "./hints.ts";
import { Pages } from "./pages.ts";
import { Random } from "./random.ts";
import { range } from "./text.ts";
import { Defs, Words } from "./words.ts";

/**
 * FILES are those that the engine keeps in memory. A .hot file is the start of
 * a .bin file in PAGED, whose rest is read in blocks.
 */
export const FILES = [
	...["entries.bin", "postings.bin", "forms.fst", "lemmas.fst", "first.bin", "words.bin", "pages.bin", "examples.hot", "browse.hot"],
	"random.bin",
	"hints.json",
];
export const PAGED = ["examples.bin", "browse.bin"];

/** AT_ONCE is how many files are read at the same time. */
const AT_ONCE = 6;

/** Manifest is dist/data.json. FILES are stored in parts of so many bytes. */
export interface Manifest {
	files: string;
	part: number;
	sizes: Record<string, number>;
	version: string;
}

export class App {
	readonly version: string;
	readonly ix: Index;
	readonly defs: Defs;
	readonly words: Words;
	readonly pages: Pages;
	readonly ex: Examples;
	readonly browse: Browse;
	readonly random: Random;
	readonly hints: Hints;

	private constructor({ version, sizes }: Manifest, files: Uint8Array[], load: Load) {
		const [entries, postings, forms, lemmas, first, words, pages, examples, browse, random, hints] = files;
		const pager = new Pager(load);
		const blob = (name: string, hot: Uint8Array) => new Blob(name, hot, sizes[name], pager);
		this.version = version;
		this.ix = new Index([entries, postings, forms, lemmas]);
		this.defs = new Defs(first);
		this.words = new Words(words, this.ix.n);
		this.pages = new Pages(pages);
		this.ex = new Examples(blob("examples.bin", examples));
		this.browse = new Browse(blob("browse.bin", browse), this.ex);
		this.random = new Random(random);
		this.hints = new Hints(hints, this.ix);
	}

	/** open starts an engine, whose files load gets from dist/engine. */
	static async open(data: Manifest, load: Load): Promise<App> {
		const files = FILES.map((name) => new Uint8Array(data.sizes[name]));
		const parts = FILES.flatMap((name, i) => range(0, Math.ceil(data.sizes[name] / data.part)).map((k) => ({ name, i, k }))).values();
		const read = async () => {
			for (const { name, i, k } of parts) files[i].set(new Uint8Array(await load(`hot/${name}/${k}`)), k * data.part);
		};
		await Promise.all(range(0, AT_ONCE).map(read));
		return new App(data, files, load);
	}
}
