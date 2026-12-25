/** The etymologies, from the etymological dictionaries of Kotus: etym.bin. */

import { Reader } from "../../engine/src/data.ts";
import { Writer, parsed, read, write, type Shared } from "./files.ts";
import { group, norm, order, partition, sorted } from "./text.ts";

/** Text is a piece of a text, and k its kind. */
export interface Text {
	k: string;
	t: string;
	title?: string;
}

export interface Cognate {
	lang: string;
	full: string;
	words: { w: string; g: string }[];
	doubt: boolean;
}

export interface Derived {
	word: string;
	first: Text[];
	note: Text[];
	since?: string;
}

export interface Note {
	text: Text[];
	source: string;
}

export interface Article {
	book: string;
	head: string;
	hom: number;
	url: string;
	kind: string;
	doubt: boolean;
	/** depth is the widest circle of related languages with the word, or -1. */
	depth: number;
	chain: Cognate[];
	story: Text[][];
	first: Text[];
	since: string;
	spread: Text[];
	derived: Derived[];
	near: Cognate[];
	far: Cognate[];
	notes: Note[];
	credit?: string;
}

/** Origin is an article on a word, or on the word via. */
export interface Origin {
	via: string;
	gloss: string;
	article: Article;
}

export class Etym {
	readonly file: Shared;
	private b: Buffer;

	constructor(file: Shared) {
		this.file = file;
		this.b = Buffer.from(file);
	}

	static open(dir: string): Etym {
		return new Etym(read(`${dir}/etym.bin`));
	}

	private u32(at: number): number {
		return this.b.readUInt32LE(at);
	}

	private key(i: number): Reader {
		return new Reader(this.b, this.u32(8 + 4 * i));
	}

	of(lemma: string): Origin[] {
		const [key, n] = [norm(lemma), this.u32(0)];
		const i = partition(n, (i) => order(this.key(i).str(), key) < 0);
		const r = this.key(Math.min(i, n - 1));
		if (r.str() !== key) return [];
		return r.list(() => {
			const at = 8 + 4 * (n + r.num());
			const gloss = r.str();
			const article: Article = JSON.parse(this.b.toString("utf8", this.u32(at), this.u32(at + 4)));
			return { via: norm(article.head) === key ? "" : article.head, gloss, article };
		});
	}
}

interface Line extends Partial<Article> {
	words?: { word?: string; gloss?: string }[];
}

const texts = (v: Partial<Text>[] = []): Text[] => v.map(({ k = "", t = "", title }) => ({ k, t, title: title || undefined }));

const cognates = (v: Partial<Cognate>[] = []): Cognate[] =>
	v.map(({ lang = "", full = "", words = [], doubt = false }) => ({ lang, full, words: words.map(({ w = "", g = "" }) => ({ w, g })), doubt }));

/** article fills in what a line lacks. */
function article(x: Line): Article {
	const { book = "", head = "", hom = 0, url = "", kind = "", doubt = false, depth = 0, since = "", credit } = x;
	return {
		...{ book, head, hom, url, kind, doubt, depth },
		chain: cognates(x.chain),
		story: (x.story ?? []).map(texts),
		first: texts(x.first),
		since,
		spread: texts(x.spread),
		derived: (x.derived ?? []).map((d) => ({ word: d.word ?? "", first: texts(d.first), note: texts(d.note), since: d.since || undefined })),
		near: cognates(x.near),
		far: cognates(x.far),
		notes: (x.notes ?? []).map((n) => ({ text: texts(n.text), source: n.source ?? "" })),
		credit: credit || undefined,
	};
}

export function build(src: string, dir: string): void {
	const BOOKS = ["SSA", "SSES", "KS"];
	const articles: string[] = [];
	const by = new Map<string, { rank: number; at: number; gloss: string }[]>();
	for (const line of parsed<Line>(read(src))) {
		const a = article(line);
		const at = articles.length;
		for (const { word = "", gloss = "" } of line.words ?? []) {
			const key = norm(word);
			const rank = Math.max(0, BOOKS.indexOf(a.book)) + (key === norm(a.head) ? 0 : 10);
			if (!by.get(key)?.some((x) => x.at === at)) group(by, key, { rank, at, gloss });
		}
		articles.push(JSON.stringify(a));
	}
	const w = new Writer();
	w.u32(by.size);
	w.u32(articles.length);
	const places = w.reserve(by.size);
	const bodies = w.reserve(articles.length + 1);
	sorted(by).forEach(([key, same], i) => {
		w.mark(places + 4 * i);
		w.str(key);
		w.num(same.length);
		for (const x of same.sort((a, b) => a.rank - b.rank)) {
			w.num(x.at);
			w.str(x.gloss);
		}
	});
	articles.forEach((a, i) => {
		w.mark(bodies + 4 * i);
		w.bytes(Buffer.from(a));
	});
	w.mark(bodies + 4 * articles.length);
	write(`${dir}/etym.bin`, w.done());
	console.log(`${articles.length} articles, ${by.size} words`);
}
