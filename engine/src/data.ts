/** Reads the files that sana writes, in place. */

import { order } from "./text.ts";

const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
/** Texts of more bytes than this are quicker to decode at once. */
const LONG = 48;

export function utf8(b: Uint8Array, from: number, to: number): string {
	// A decoder may refuse shared memory, so it gets a copy.
	if (to - from > LONG) return decoder.decode(b.slice(from, to));
	let s = "";
	for (let i = from; i < to; ) {
		const c = b[i++];
		if (c < 0x80) s += String.fromCharCode(c);
		else if (c < 0xe0) s += String.fromCharCode(((c & 0x1f) << 6) | (b[i++] & 0x3f));
		else return decoder.decode(b.slice(from, to));
	}
	return s;
}

/** unpacked gives n files that sana/src/site.ts packed into one, with their sizes first. */
export function unpacked(b: Uint8Array, n: number): Uint8Array[] {
	const sizes = new Data(b);
	let at = 4 * n;
	return Array.from({ length: n }, (_, i) => b.subarray(at, (at += sizes.u32(4 * i))));
}

export class Reader {
	b: Uint8Array;
	at: number;

	constructor(b: Uint8Array, at = 0) {
		this.b = b;
		this.at = at;
	}

	num(): number {
		const x = this.b[this.at++];
		if (x < 0x80) return x;
		let n = x & 0x7f;
		for (let size = 128; ; size *= 128) {
			const x = this.b[this.at++];
			n += (x & 0x7f) * size;
			if (x < 0x80) return n;
		}
	}

	str(): string {
		const n = this.num();
		return utf8(this.b, this.at, (this.at += n));
	}

	list<T>(f: () => T): T[] {
		const n = this.num();
		const out: T[] = [];
		for (let i = 0; i < n; i++) out.push(f());
		return out;
	}

	nums(): number[] {
		return this.list(() => this.num());
	}

	strs(): string[] {
		return this.list(() => this.str());
	}
}

export class Data {
	readonly b: Uint8Array;
	private view: DataView;

	constructor(b: Uint8Array) {
		this.b = b;
		this.view = new DataView(b.buffer, b.byteOffset, b.length);
	}

	u32(at: number): number {
		return this.view.getUint32(at, true);
	}

	u16(at: number): number {
		return this.view.getUint16(at, true);
	}

	read(at: number): Reader {
		return new Reader(this.b, at);
	}

	/**
	 * find looks a key up in a table: how many there are, where each is, and
	 * the keys in order. It gives the key's place and what follows it.
	 */
	find(table: number, key: string): [number, Reader] | undefined {
		let [lo, hi] = [0, this.u32(table)];
		while (lo < hi) {
			const mid = (lo + hi) >>> 1;
			const r = this.read(this.u32(table + 4 + 4 * mid));
			const c = order(r.str(), key);
			if (c < 0) lo = mid + 1;
			else if (c > 0) hi = mid;
			else return [mid, r];
		}
	}
}
