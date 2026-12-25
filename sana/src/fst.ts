/** Builds maps of words as transducers that engine/src/fst.ts reads, in version 2 of the format of the Rust crate fst. */

import { COMMON, Fst, INDEXED } from "../../engine/src/fst.ts";

const VERSION = 2;
const HEADER = 16;

const encoder = new TextEncoder();

/** State is a node that may still get ways on: n so far, each a byte, what it adds to the value and the address it leads to. */
class State {
	isLast = false;
	out = 0;
	n = 0;
	readonly keys = new Uint8Array(256);
	readonly outs = new Float64Array(256);
	readonly to = new Uint32Array(256);

	clear(): void {
		this.isLast = false;
		this.out = 0;
		this.n = 0;
	}

	push(key: number, out: number): void {
		this.keys[this.n] = key;
		this.outs[this.n++] = out;
	}

	/** delay adds to the value of each word through here. */
	delay(more: number): void {
		if (this.isLast) this.out += more;
		for (let i = 0; i < this.n; i++) this.outs[i] += more;
	}
}

/** Written is what a builder wrote so far. */
class Written extends Fst {
	has(at: number, s: State): boolean {
		const n = this.node(at);
		if (n.n !== s.n || n.isLast !== s.isLast || n.out !== s.out) return false;
		for (let i = 0; i < s.n; i++) {
			if (this.key(n, s.n - 1 - i) !== s.keys[i]) return false;
			this.follow(n, s.n - 1 - i);
			if (this.next !== s.to[i] || this.out !== s.outs[i]) return false;
		}
		return true;
	}
}

/** size is how many bytes a number takes. */
function size(n: number): number {
	let bytes = 0;
	for (; n >= 1; n /= 256) bytes++;
	return bytes;
}

class Builder {
	private b = new Uint8Array(1 << 16);
	private at = HEADER;
	private last = 1;
	/** table has the address of each node that was written, by its hash. */
	private table = new Uint32Array(1 << 12);
	private hashes = new Uint32Array(1 << 12);
	private n = 0;
	private written = new Written(this.b);

	private put(n: number, bytes: number): void {
		for (; bytes; bytes--) {
			this.b[this.at++] = n % 256;
			n = Math.floor(n / 256);
		}
	}

	/** add writes a node, unless there is one like it, and gives its address. */
	add(s: State): number {
		if (s.isLast && !s.n && !s.out) return 0;
		let h = 0;
		const mix = (x: number) => (h = Math.imul(h ^ (h >>> 15) ^ x, 0x9e3779b1));
		mix(s.out * 2 + Number(s.isLast));
		for (let i = 0; i < s.n; i++) {
			mix(s.keys[i]);
			mix(s.outs[i]);
			mix(s.to[i]);
		}
		h >>>= 0;
		let i = h & (this.table.length - 1);
		for (; this.table[i]; i = (i + 1) & (this.table.length - 1)) {
			if (this.hashes[i] === h && this.written.has(this.table[i], s)) return this.table[i];
		}
		this.write(s);
		[this.table[i], this.hashes[i]] = [this.last, h];
		if (++this.n * 2 > this.table.length) this.grow();
		return this.last;
	}

	private grow(): void {
		const [table, hashes] = [this.table, this.hashes];
		const n = 2 * table.length;
		[this.table, this.hashes] = [new Uint32Array(n), new Uint32Array(n)];
		table.forEach((at, k) => {
			if (!at) return;
			let i = hashes[k] & (n - 1);
			while (this.table[i]) i = (i + 1) & (n - 1);
			[this.table[i], this.hashes[i]] = [at, hashes[k]];
		});
	}

	private write(s: State): void {
		const { n } = s;
		// A node takes at most eight bytes for each number.
		if (this.at + 17 * (n + 1) + 256 > this.b.length) {
			const b = new Uint8Array(2 * this.b.length);
			b.set(this.b);
			this.b = b;
			this.written = new Written(b);
		}
		const start = this.at;
		const back = (i: number) => s.to[i] && start - s.to[i];
		if (n === 1 && !s.isLast) {
			const common = COMMON.indexOf(s.keys[0]) + 1;
			const isNext = s.to[0] === this.last && !s.outs[0];
			if (!isNext) this.putSizes(this.putAll([s.outs[0]]), this.putAll([back(0)]));
			if (!common) this.put(s.keys[0], 1);
			this.put((isNext ? 0xc0 : 0x80) | common, 1);
		} else {
			const last = Array.from({ length: n }, (_, i) => n - 1 - i);
			const outs = last.map((i) => s.outs[i]);
			const outSize = this.putAll(s.isLast ? [s.out, ...outs] : outs);
			const toSize = this.putAll(last.map(back));
			for (const i of last) this.put(s.keys[i], 1);
			if (n > INDEXED) {
				this.b.fill(0xff, this.at, this.at + 256);
				for (let i = 0; i < n; i++) this.b[this.at + s.keys[i]] = i;
				this.at += 256;
			}
			this.putSizes(outSize, toSize);
			// A count of none is not told, and so stands for one that does not fit.
			const isTold = n > 0 && n < 64;
			if (!isTold) this.put(n === 256 ? 1 : n, 1);
			this.put((s.isLast ? 0x40 : 0) | (isTold ? n : 0), 1);
		}
		this.last = this.at - 1;
	}

	/** putAll writes numbers in as many bytes as the largest takes, and gives how many. */
	private putAll(all: number[]): number {
		const bytes = size(Math.max(0, ...all));
		for (const n of all) this.put(n, bytes);
		return bytes;
	}

	private putSizes(out: number, to: number): void {
		this.put((to << 4) | out, 1);
	}

	done(root: number, n: number): Uint8Array {
		const out = new Uint8Array(this.at + 16);
		out.set(this.b.subarray(0, this.at));
		const view = new DataView(out.buffer);
		view.setUint32(0, VERSION, true);
		view.setUint32(this.at, n, true);
		view.setUint32(this.at + 8, root, true);
		return out;
	}
}

/** build makes a map of words, which come in order, each with a number. */
export function build(words: Iterable<[string, number]>): Uint8Array {
	const b = new Builder();
	/** states has the nodes on the way to the last word, and more to use again. */
	const states = [new State()];
	let depth = 0;
	const close = (to: number) => {
		for (; depth > to; depth--) {
			const s = states[depth - 1];
			s.to[s.n - 1] = b.add(states[depth]);
		}
	};
	let key = new Uint8Array(1 << 8);
	let n = 0;
	for (const [word, value] of words) {
		if (key.length < 3 * word.length) key = new Uint8Array(6 * word.length);
		const { written } = encoder.encodeInto(word, key);
		let i = 0;
		let out = value;
		for (; i < depth && i < written; i++) {
			const s = states[i];
			if (s.keys[s.n - 1] !== key[i]) break;
			// What the words that start alike do not share moves on.
			const more = Math.max(0, s.outs[s.n - 1] - out);
			s.outs[s.n - 1] -= more;
			out -= s.outs[s.n - 1];
			if (more) states[i + 1].delay(more);
		}
		close(i);
		for (; depth < written; depth++) {
			states[depth].push(key[depth], out);
			out = 0;
			(states[depth + 1] ??= new State()).clear();
		}
		states[depth].isLast = true;
		n++;
	}
	close(0);
	return b.done(b.add(states[0]), n);
}
