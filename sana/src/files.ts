/** Reads and writes the data files. */

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { group, norm, unique } from "./text.ts";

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

/** Lines says where the lines on each word are in a file: from and to, in turn. */
export interface Lines {
	file: Shared;
	places: Map<string, number[]>;
}

/** byWord finds the lines on each word. wordsOf tells which words those of a line are. */
export function byWord<T>(file: Shared, wordsOf: (x: T) => string[]): Lines {
	const places = new Map<string, number[]>();
	let at = 0;
	for (const line of lines(file)) {
		const end = at + Buffer.byteLength(line);
		for (const w of unique(wordsOf(JSON.parse(line)).map(norm))) {
			group(places, w, at);
			group(places, w, end);
		}
		at = end + 1;
	}
	return { file, places };
}

/** onWord reads the lines on a word. */
export function onWord<T>({ file, places }: Lines, key: string): T[] {
	const v = places.get(key) ?? [];
	const b = Buffer.from(file);
	return v.flatMap((from, i) => (i % 2 ? [] : [JSON.parse(b.toString("utf8", from, v[i + 1])) as T]));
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

/** Writer lays out a file for engine/src/data.ts to read. */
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

	/** align goes on to a place where numbers can be read in place. */
	align(): void {
		while (this.at % 4) this.num(0);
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
