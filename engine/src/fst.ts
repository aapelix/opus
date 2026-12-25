/** Reads maps of words as transducers: versions 1 to 3 of the format of the Rust crate fst. */

import { utf8 } from "./data.ts";

/** COMMON are the bytes that a node with one way on has in its first byte. */
export const COMMON = Uint8Array.from("te/oasripcnw.hlm-du012g=:bf3y5&_4v9678k%?xCDASFIBEjPTzRNM+LOqH", (c) => c.charCodeAt(0));
/** NONE is the last address that is no node: 0 ends a word and leads nowhere. */
const NONE = 1;
/** Nodes with more ways than this have an index of them, since version 2. */
export const INDEXED = 32;
const MOST_EDITS = 2;
const ROW = 2 * MOST_EDITS + 1;
const FAR = 9;

const encoder = new TextEncoder();

/** Node is one state. Its ways on are stored last first. */
class Node {
	n = 0;
	isLast = false;
	out = 0;
	/** key is that of the only way, which leads to only with onlyOut, or -1. */
	key = -1;
	only = 0;
	onlyOut = 0;
	keys = 0;
	to = 0;
	toSize = 0;
	outs = 0;
	outSize = 0;
	bottom = 0;
}

/** Place is where a word leads, and the sum of what is on the way. */
export interface Place {
	at: number;
	sum: number;
}

export class Fst {
	private b: Uint8Array;
	private root: number;
	private indexed: number;
	/** next and out are where the last step led. */
	protected next = 0;
	protected out = 0;
	private spare = new Node();

	constructor(b: Uint8Array) {
		this.b = b;
		this.indexed = b[0] >= 2 ? INDEXED : Infinity;
		// A checksum comes last in version 3. An empty map has no words: no node is at NONE.
		this.root = b.length ? this.uint(b.length - (b[0] >= 3 ? 12 : 8), 4) : NONE;
	}

	private uint(at: number, n: number): number {
		let v = 0;
		for (let i = at + n - 1; i >= at; i--) v = v * 256 + this.b[i];
		return v;
	}

	/** node reads the node at an address, into one that is no longer needed if it is given. */
	protected node(at: number, n = new Node()): Node {
		n.n = n.out = 0;
		n.key = -1;
		n.isLast = at === 0;
		if (at <= NONE) return n;
		const { b } = this;
		const head = b[at];
		let p = at;
		if (head & 0x80) {
			n.n = 1;
			n.key = head & 0x3f ? COMMON[(head & 0x3f) - 1] : b[--p];
			if (head & 0x40) {
				n.only = p - 1;
				n.onlyOut = 0;
				return n;
			}
			const sizes = b[--p];
			p -= sizes >> 4;
			const back = this.uint(p, sizes >> 4);
			p -= sizes & 15;
			n.only = back && p - back;
			n.onlyOut = this.uint(p, sizes & 15);
			return n;
		}
		n.isLast = (head & 0x40) !== 0;
		n.n = head & 0x3f;
		if (!n.n) {
			n.n = b[--p];
			// 256 does not fit in a byte.
			if (n.n === 1) n.n = 256;
		}
		const sizes = b[--p];
		n.toSize = sizes >> 4;
		n.outSize = sizes & 15;
		if (n.n > this.indexed) p -= 256;
		n.keys = p -= n.n;
		n.to = p -= n.n * n.toSize;
		n.outs = p -= n.n * n.outSize;
		if (n.isLast && n.outSize) n.out = this.uint((p -= n.outSize), n.outSize);
		n.bottom = p;
		return n;
	}

	protected key(n: Node, i: number): number {
		return n.key < 0 ? this.b[n.keys + i] : n.key;
	}

	/** follow takes way i of n, in the order they are stored. */
	protected follow(n: Node, i: number): void {
		if (n.key >= 0) {
			this.next = n.only;
			this.out = n.onlyOut;
			return;
		}
		const back = this.uint(n.to + i * n.toSize, n.toSize);
		this.next = back && n.bottom - back;
		this.out = this.uint(n.outs + i * n.outSize, n.outSize);
	}

	/** step takes the way with a key from the node at an address, if it has one. */
	private step(at: number, key: number): boolean {
		if (at <= NONE) return false;
		const { b } = this;
		const head = b[at];
		if (head & 0x80) {
			const common = head & 0x3f;
			if ((common ? COMMON[common - 1] : b[at - 1]) !== key) return false;
			let p = common ? at : at - 1;
			if (head & 0x40) {
				this.next = p - 1;
				this.out = 0;
				return true;
			}
			const sizes = b[--p];
			p -= sizes >> 4;
			const back = this.uint(p, sizes >> 4);
			p -= sizes & 15;
			this.next = back && p - back;
			this.out = this.uint(p, sizes & 15);
			return true;
		}
		const n = this.node(at, this.spare);
		if (n.n > this.indexed) {
			const i = b[n.keys + n.n + key];
			if (i >= n.n) return false;
			this.follow(n, n.n - 1 - i);
			return true;
		}
		for (let i = 0; i < n.n; i++) {
			if (b[n.keys + i] === key) {
				this.follow(n, i);
				return true;
			}
		}
		return false;
	}

	/** walk goes on from a place by a word. */
	walk(word: string, from: Place = { at: this.root, sum: 0 }): Place | undefined {
		let { at, sum } = from;
		const go = (key: number) => {
			if (!this.step(at, key)) return false;
			at = this.next;
			sum += this.out;
			return true;
		};
		for (let i = 0; i < word.length; i++) {
			const c = word.charCodeAt(i);
			if (c < 0x80) {
				if (!go(c)) return;
			} else if (c < 0x800) {
				if (!go(0xc0 | (c >> 6)) || !go(0x80 | (c & 0x3f))) return;
			} else {
				return encoder.encode(word.slice(i)).every(go) ? { at, sum } : undefined;
			}
		}
		return { at, sum };
	}

	/** value gives what a word that ends at a place has. */
	value({ at, sum }: Place): number | undefined {
		if (at <= NONE) return at === 0 ? sum : undefined;
		const head = this.b[at];
		if (head & 0x80 || !(head & 0x40)) return;
		return sum + this.node(at).out;
	}

	get(word: string): number | undefined {
		const place = this.walk(word);
		return place && this.value(place);
	}

	/** starting calls f with each word that starts with p, in order, until it returns false. */
	starting(p: string, f: (word: string, value: number) => boolean): void {
		const place = this.walk(p);
		if (place) this.each(place.at, place.sum, Array.from(encoder.encode(p)), f);
	}

	private each(at: number, sum: number, key: number[], f: (word: string, value: number) => boolean): boolean {
		const n = this.node(at);
		if (n.isLast && !f(text(key), sum + n.out)) return false;
		for (let i = n.n - 1; i >= 0; i--) {
			this.follow(n, i);
			key.push(this.key(n, i));
			const isOn = this.each(this.next, sum + this.out, key, f);
			key.pop();
			if (!isOn) return false;
		}
		return true;
	}

	/** near calls f with each word at most d edits, 1 or 2, from w, and how many edits that is. */
	near(w: string, d: number, f: (word: string, value: number, edits: number) => void): void {
		const word = Array.from(w, (c) => c.codePointAt(0)!);
		const letters = Array.from(w, (c) => encoder.encode(c));
		const firsts = letters.map((b) => b[0]);
		const n = word.length;
		const wide = 2 * d;
		const key: number[] = [];
		/** nodes has a node for each place in the key, to read into. */
		const nodes: Node[] = [];
		// rows has the edits between each start of the key, of i letters, and the
		// starts of the word whose length is i-d to i+d.
		const rows = new Uint8Array(ROW * (n + d + 2)).fill(FAR);
		for (let j = 0; j <= d; j++) rows[d + j] = j;

		const visit = (at: number, i: number, sum: number) => {
			const row = ROW * i;
			let least = FAR;
			let ways = 0;
			let way = 0;
			for (let k = 0; k <= wide; k++) {
				const edits = rows[row + k];
				if (edits < least) least = edits;
				if (edits === d) {
					ways++;
					way = k;
				}
			}
			if (least === d && ways === 1) return finish(at, i + way - d, sum);
			const end = n + d - i;
			if (end >= 0 && end <= wide && rows[row + end] <= d) {
				const value = this.value({ at, sum });
				if (value !== undefined) f(text(key), value, rows[row + end]);
			}
			if (least < d) return every(at, i, sum);
			// With no edits left, only a letter of the word can come next.
			for (let k = 0; k <= wide; k++) {
				const b = rows[row + k] === d ? firsts[i + k - d] : undefined;
				if (b === undefined || (k > 0 && isTried(i, row, k, b)) || !this.step(at, b)) continue;
				start(b, this.next, i, sum + this.out);
			}
		};

		/** finish goes on by the rest of the word, from letter j, as nothing else can match. */
		const finish = (at: number, j: number, sum: number) => {
			for (let k = j; k < n; k++) {
				for (const b of letters[k]) {
					if (!this.step(at, b)) return;
					at = this.next;
					sum += this.out;
				}
			}
			const value = this.value({ at, sum });
			if (value !== undefined) f(text(key) + String.fromCodePoint(...word.slice(j)), value, d);
		};

		/** isTried is true if one of the letters before letter k starts with the same byte. */
		const isTried = (i: number, row: number, k: number, b: number) => {
			for (let j = 0; j < k; j++) if (rows[row + j] === d && firsts[i + j - d] === b) return true;
			return false;
		};

		const every = (at: number, i: number, sum: number) => {
			const node = this.node(at, (nodes[key.length] ??= new Node()));
			const isOther = (b: number) => {
				for (let j = Math.max(0, i - d); j <= i + d && j < n; j++) if (firsts[j] === b) return false;
				return b < 0x80;
			};
			for (let k = 0; k < node.n; k++) {
				const b = this.key(node, k);
				if (isOther(b)) continue;
				this.follow(node, k);
				start(b, this.next, i, sum + this.out);
			}
			// Letters that the word does not have here all lead to the same edits.
			if (edit(-1, i) > d) return;
			for (let k = 0; k < node.n; k++) {
				const b = this.key(node, k);
				if (!isOther(b)) continue;
				this.follow(node, k);
				key.push(b);
				visit(this.next, i + 1, sum + this.out);
				key.pop();
			}
		};

		const start = (b: number, at: number, i: number, sum: number) => {
			key.push(b);
			if (b < 0x80) letter(b, at, i, sum);
			else {
				const more = Math.clz32(~b << 24) - 1;
				rest(more, b & (0x3f >> more), at, i, sum);
			}
			key.pop();
		};

		/** rest reads the last bytes of a letter. */
		const rest = (more: number, c: number, at: number, i: number, sum: number) => {
			if (more === 0) return letter(c, at, i, sum);
			const node = this.node(at, (nodes[key.length] ??= new Node()));
			for (let k = 0; k < node.n; k++) {
				const b = this.key(node, k);
				this.follow(node, k);
				key.push(b);
				rest(more - 1, (c << 6) | (b & 0x3f), this.next, i, sum + this.out);
				key.pop();
			}
		};

		const letter = (c: number, to: number, i: number, sum: number) => {
			if (edit(c, i) <= d) visit(to, i + 1, sum);
		};

		/** edit fills the row after letter i of a key, and gives the fewest edits in it. */
		const edit = (c: number, i: number): number => {
			const old = ROW * i;
			const now = old + ROW;
			let best = FAR;
			let left = FAR;
			for (let k = 0; k <= wide; k++) {
				const j = i + 1 + k - d;
				let v = FAR;
				if (j >= 0 && j <= n) {
					if (k < wide) v = rows[old + k + 1] + 1;
					if (j > 0) {
						const same = rows[old + k] + (word[j - 1] === c ? 0 : 1);
						if (same < v) v = same;
						if (left < v) v = left + 1;
					}
					if (v > FAR) v = FAR;
				}
				rows[now + k] = left = v;
				if (v < best) best = v;
			}
			return best;
		};

		visit(this.root, 0, 0);
	}
}

function text(key: number[]): string {
	return utf8(Uint8Array.from(key), 0, key.length);
}
