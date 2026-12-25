/** Reads and writes the data files. */

import fs from "node:fs";
import { fileURLToPath } from "node:url";

/** Shared is a file in memory that every thread can read. */
export type Shared = SharedArrayBuffer;

export const HERE = fileURLToPath(new URL("..", import.meta.url));

export function text(name: string): string {
	return fs.readFileSync(`${HERE}/text/${name}.txt`, "utf8");
}

export function share(b: Uint8Array): Shared {
	const out = new SharedArrayBuffer(b.length);
	new Uint8Array(out).set(b);
	return out;
}

export function read(path: string): Shared {
	const f = fs.openSync(path, "r");
	const out = new SharedArrayBuffer(fs.fstatSync(f).size);
	for (let at = 0; at < out.byteLength; ) at += fs.readSync(f, Buffer.from(out), at, Math.min(out.byteLength - at, 1 << 30), at);
	fs.closeSync(f);
	return out;
}

/** write puts a whole file in place at once. */
export function write(path: string, b: Uint8Array): void {
	fs.writeFileSync(`${path}.tmp`, b);
	fs.renameSync(`${path}.tmp`, path);
}

/** lines gives the lines of a file that are not empty. */
export function* lines(file: Shared): Generator<string> {
	const b = Buffer.from(file);
	for (let at = 0; at < b.length; ) {
		let end = b.indexOf(10, at);
		if (end < 0) end = b.length;
		if (end > at) yield b.toString("utf8", at, end);
		at = end + 1;
	}
}

export function* parsed<T>(file: Shared): Generator<T> {
	for (const line of lines(file)) yield JSON.parse(line);
}

const scratch = Buffer.alloc(1 << 12);

function utf8(s: string): Uint8Array {
	return 3 * s.length > scratch.length ? Buffer.from(s) : scratch.subarray(0, scratch.write(s, 0));
}

/** Digest is FNV-1a in 64 bits, enough to see whether a file has changed. */
export class Digest {
	hi = 0xcbf29ce4 | 0;
	lo = 0x84222325 | 0;

	add(b: Uint8Array | string): this {
		if (typeof b === "string") b = utf8(b);
		let { hi, lo } = this;
		for (let i = 0; i < b.length; i++) {
			lo ^= b[i];
			const low = (lo >>> 0) * 0x1b3;
			hi = (Math.imul(hi, 0x1b3) + (lo << 8) + Math.floor(low / 2 ** 32)) | 0;
			lo = low | 0;
		}
		[this.hi, this.lo] = [hi, lo];
		return this;
	}

	get value(): bigint {
		return (BigInt(this.hi >>> 0) << 32n) | BigInt(this.lo >>> 0);
	}

	get hex(): string {
		return this.value.toString(16).padStart(16, "0");
	}
}

/** digest gives as much of the digest of a text as fits in a number. */
export function digest(s: string): number {
	const { hi, lo } = new Digest().add(s);
	return (hi >>> 0) * 2 ** 21 + (lo >>> 11);
}

/** fnv is FNV-1a in 32 bits. */
export function fnv(s: string): number {
	const b = utf8(s);
	let h = 0x811c9dc5;
	for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
	return h >>> 0;
}

/** Reader reads what Writer writes. */
export class Reader {
	b: Buffer;
	at: number;

	constructor(b: Buffer, at = 0) {
		this.b = b;
		this.at = at;
	}

	num(): number {
		let n = 0;
		for (let size = 1; ; size *= 128) {
			const x = this.b[this.at++];
			n += (x & 0x7f) * size;
			if (x < 0x80) return n;
		}
	}

	str(): string {
		const n = this.num();
		return this.b.toString("utf8", this.at, (this.at += n));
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

/** Writer lays out a file for engine::data to read. */
export class Writer {
	b = Buffer.alloc(1 << 8);
	at = 0;

	/** room makes room for n more bytes. */
	private room(n: number): void {
		if (this.at + n <= this.b.length) return;
		const b = Buffer.alloc(Math.max(2 * this.b.length, this.at + n));
		b.set(this.b.subarray(0, this.at));
		this.b = b;
	}

	done(): Buffer {
		return this.b.subarray(0, this.at);
	}

	u32(n: number): void {
		this.room(4);
		this.at = this.b.writeUInt32LE(n, this.at);
	}

	u16(n: number): void {
		this.room(2);
		this.at = this.b.writeUInt16LE(n, this.at);
	}

	num(n: number): void {
		this.room(8);
		for (; n >= 0x80; n = Math.floor(n / 128)) this.b[this.at++] = (n % 128) | 0x80;
		this.b[this.at++] = n;
	}

	bytes(b: Uint8Array): void {
		this.room(b.length);
		this.b.set(b, this.at);
		this.at += b.length;
	}

	str(s: string): void {
		this.room(3 * s.length + 8);
		// Most are short, so that their length takes a byte.
		const n = this.b.write(s, this.at + 1);
		if (n < 0x80) {
			this.b[this.at] = n;
			this.at += n + 1;
			return;
		}
		this.num(n);
		this.at += this.b.write(s, this.at);
	}

	strs(v: readonly string[]): void {
		this.num(v.length);
		for (const s of v) this.str(s);
	}

	nums(v: readonly number[]): void {
		this.num(v.length);
		for (const n of v) this.num(n);
	}

	/** reserve makes room for n numbers that put fills in later. */
	reserve(n: number): number {
		const at = this.at;
		this.room(4 * n);
		this.b.fill(0, at, (this.at += 4 * n));
		return at;
	}

	put(at: number, n: number): void {
		this.b.writeUInt32LE(n, at);
	}

	/** mark puts where the file ends now. */
	mark(at: number): void {
		this.put(at, this.at);
	}

	/** table writes keys in order, each with what f writes of it. */
	table<V>(m: [string, V][], f: (v: V) => void): void {
		this.u32(m.length);
		const at = this.reserve(m.length);
		m.forEach(([k, v], i) => {
			this.mark(at + 4 * i);
			this.str(k);
			f(v);
		});
	}
}

/** written gives what f writes. */
export function written(f: (w: Writer) => void): Buffer {
	const w = new Writer();
	f(w);
	return w.done();
}
