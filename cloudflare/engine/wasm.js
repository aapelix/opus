const encoder = new TextEncoder();
const decoder = new TextDecoder();
const PAGED = ["examples.bin", "browse.bin"]; // PAGED in engine/src/lib.rs

/**
 * Wasm runs the engine. data is dist/data.json, and peek gives a file of
 * dist/engine if it can at once.
 */
export class Wasm {
	constructor(module, data, peek) {
		const read = (file, block, at, size) => {
			const body = peek(`${PAGED[file]}/${block}`);
			if (body?.byteLength !== size) return 0;
			this.put(at, body);
			return 1;
		};
		this.data = data;
		this.exports = new WebAssembly.Instance(module, { host: { read } }).exports;
	}

	/** parts lists the files to put in before the start, and where. */
	parts() {
		const { hot, sizes, part } = this.data;
		return hot.flatMap((name, i) => {
			const at = this.exports.file(i, sizes[name]) >>> 0;
			return Array.from({ length: Math.ceil(sizes[name] / part) }, (_, k) => ({ name: `hot/${name}/${k}`, at: at + k * part }));
		});
	}

	bytes(at, size) {
		return new Uint8Array(this.exports.memory.buffer, at >>> 0, size);
	}

	put(at, body) {
		this.bytes(at, body.byteLength).set(new Uint8Array(body));
	}

	write(text) {
		const b = encoder.encode(text);
		this.put(this.exports.input(b.length), b);
	}

	start() {
		this.write(this.data.version);
		this.exports.start(...PAGED.map((name) => this.data.sizes[name]));
	}

	/** handle answers a request, or tells which files it is missing. */
	handle(method, path, body = "") {
		this.write(`${method} ${path}\n${body}`);
		const at = this.exports.handle() >>> 0;
		const [status, head, size] = new Uint32Array(this.bytes(at, 12).slice().buffer);
		const lines = decoder.decode(this.bytes(at + 12, head)).split("\n").slice(0, -1);
		if (!status) return { missing: lines };
		return { status, headers: lines.map((l) => l.split(/: (.*)/, 2)), body: this.bytes(at + 12 + head, size).slice() };
	}
}
