/** Reads the big files in blocks, of which it keeps those used last. */

import { Data, Reader, utf8 } from "./data.ts";

export const BLOCK = 1 << 16;
const KEPT = 192;
/** SHORT is how much is read of a string at first. */
const SHORT = 64;

/** Load gets a file, such as "browse.bin/3" for block 3 of browse.bin. */
export type Load = (name: string) => Promise<ArrayBuffer> | ArrayBuffer;

export class Pager {
	private pages = new Map<string, Promise<Uint8Array>>();
	private load: Load;

	constructor(load: Load) {
		this.load = load;
	}

	/** page gives a block, which is loaded once however many ask for it. */
	page(name: string): Promise<Uint8Array> {
		let page = this.pages.get(name);
		if (page) this.pages.delete(name);
		else {
			page = this.read(name);
			if (this.pages.size >= KEPT) this.pages.delete(this.pages.keys().next().value!);
		}
		this.pages.set(name, page);
		return page;
	}

	private async read(name: string): Promise<Uint8Array> {
		try {
			return new Uint8Array(await this.load(name));
		} catch (error) {
			this.pages.delete(name);
			throw error;
		}
	}
}

/** Blob is a file whose start is in memory. */
export class Blob {
	readonly hot: Data;
	private name: string;
	private size: number;
	private pager: Pager;

	constructor(name: string, hot: Uint8Array, size: number, pager: Pager) {
		this.name = name;
		this.hot = new Data(hot);
		this.size = size;
		this.pager = pager;
	}

	async bytes(at: number, n: number): Promise<Uint8Array> {
		const end = at + n;
		const { b } = this.hot;
		if (end <= b.length) return b.subarray(at, end);
		const parts: Promise<Uint8Array>[] = [];
		for (let i = Math.floor(Math.max(at, b.length) / BLOCK); i * BLOCK < end; i++) parts.push(this.pager.page(`${this.name}/${i}`));
		const pages = await Promise.all(parts);
		if (pages.length === 1 && at >= b.length) return pages[0].subarray(at % BLOCK, (at % BLOCK) + n);
		const out = new Uint8Array(n);
		if (at < b.length) out.set(b.subarray(at));
		let from = Math.max(at, b.length);
		for (const page of pages) {
			const part = page.subarray(from % BLOCK, (from % BLOCK) + end - from);
			out.set(part, from - at);
			from += part.length;
		}
		return out;
	}

	/** u32s reads numbers, which are not to be changed. */
	async u32s(at: number, n: number): Promise<Uint32Array> {
		const b = await this.bytes(at, 4 * n);
		const isAligned = b.byteOffset % 4 === 0;
		return isAligned ? new Uint32Array(b.buffer, b.byteOffset, n) : new Uint32Array(b.slice().buffer);
	}

	/** span reads what lies between entry i of a table of places and the next. */
	async span(table: number, i: number): Promise<Reader> {
		const [at, end] = await this.u32s(table + 4 * i, 2);
		return new Reader(await this.bytes(at, end - at));
	}

	/** str reads a string that is most often short. */
	async str(at: number): Promise<string> {
		const r = new Reader(await this.bytes(at, Math.min(SHORT, this.size - at)));
		const n = r.num();
		const b = r.at + n <= r.b.length ? r.b.subarray(r.at, r.at + n) : await this.bytes(at + r.at, n);
		return utf8(b, 0, n);
	}
}
