import { DurableObject } from 'cloudflare:workers';
import { Store } from '../store.js';
import wasm from '../../dist/engine.wasm';
import data from '../../dist/data.json';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ROUNDS = 40;
const GARBAGE_KB = 6 * 1024;
const AWAKE = 60_000;

function wasi(memory) {
	const view = () => new DataView(memory().buffer);
	const none = () => 0;
	return {
		args_get: none,
		args_sizes_get: (n, size) => (view().setUint32(n, 0, true), view().setUint32(size, 0, true), 0),
		environ_get: none,
		environ_sizes_get: (n, size) => (view().setUint32(n, 0, true), view().setUint32(size, 0, true), 0),
		clock_time_get: (id, precision, at) => (view().setBigUint64(at, BigInt(Math.round(Date.now() * 1e6)), true), 0),
		random_get: (at, n) => (crypto.getRandomValues(new Uint8Array(memory().buffer, at, n)), 0),
		fd_write: (fd, list, n, written) => {
			const v = view();
			let size = 0;
			let text = '';
			for (let i = 0; i < n; i++) {
				const at = v.getUint32(list + 8 * i, true);
				const len = v.getUint32(list + 8 * i + 4, true);
				text += decoder.decode(new Uint8Array(memory().buffer, at, len));
				size += len;
			}
			v.setUint32(written, size, true);
			console.error(text);
			return 0;
		},
		poll_oneoff: (from, to, n, done) => (view().setUint32(done, n, true), 0),
		proc_exit: (code) => {
			throw new Error(`engine exited with ${code}`);
		},
		sched_yield: none,
		fd_close: none,
		fd_fdstat_get: () => 8,
		fd_fdstat_set_flags: none,
		fd_prestat_get: () => 8,
		fd_prestat_dir_name: () => 8,
		fd_read: () => 8
	};
}

class Go {
	constructor(peek) {
		const read = (name, length, block, at, size) => {
			const body = peek(`${decoder.decode(new Uint8Array(this.go.memory.buffer, name >>> 0, length))}/${block}`);
			if (body?.byteLength !== size) return 0;
			new Uint8Array(this.go.memory.buffer, at >>> 0, size).set(new Uint8Array(body));
			return 1;
		};
		const imports = wasi(() => this.go.memory);
		for (const { module, name } of WebAssembly.Module.imports(wasm)) if (module !== 'host') imports[name] ??= () => 52;
		this.go = new WebAssembly.Instance(wasm, { wasi_snapshot_preview1: imports, host: { read } }).exports;
		this.go._initialize();
	}

	write(text) {
		const b = encoder.encode(text);
		const at = this.go.input(b.length) >>> 0;
		new Uint8Array(this.go.memory.buffer, at, b.length).set(b);
	}

	handle(request) {
		this.write(request);
		const at = this.go.handle() >>> 0;
		const view = new DataView(this.go.memory.buffer, at);
		const head = view.getUint32(0, true);
		const body = view.getUint32(4, true);
		const result = JSON.parse(decoder.decode(new Uint8Array(this.go.memory.buffer, at + 8, head)));
		result.body = new Uint8Array(this.go.memory.buffer, at + 8 + head, body).slice();
		return result;
	}

	tidy() {
		if (this.go.used() > GARBAGE_KB) this.go.tidy();
	}

	put({ name, block }, bytes) {
		this.write(name);
		const at = this.go.block(block, bytes.length) >>> 0;
		new Uint8Array(this.go.memory.buffer, at, bytes.length).set(bytes);
	}
}

export class Engine extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		this.store = new Store(ctx.storage, env.ASSETS, '', data.files);
		setInterval(() => {}, AWAKE);
	}

	start() {
		this.ready ??= this.boot().catch((error) => {
			this.ready = undefined;
			throw error;
		});
		return this.ready;
	}

	async boot() {
		if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + AWAKE);
		const go = new Go((name) => this.store.peek(name));
		const parts = data.hot.flatMap((name, i) => {
			const size = data.sizes[name];
			const at = go.go.file(i, size) >>> 0;
			return Array.from({ length: Math.ceil(size / data.part) }, (_, k) => ({ name: `hot/${name}/${k}`, at: at + k * data.part }));
		});
		await this.store.each(parts, async ({ name, at }) => {
			const part = new Uint8Array(await this.store.get(name));
			new Uint8Array(go.go.memory.buffer, at, part.length).set(part);
		});
		go.write(JSON.stringify({ version: data.version, sizes: data.sizes }));
		go.go.start();
		return go;
	}

	async alarm() {
		let wait = 5_000;
		try {
			await this.start();
			wait = (await this.store.fill()) ? AWAKE : 0;
		} catch (error) {
			console.error(error);
		}
		await this.ctx.storage.setAlarm(Date.now() + wait);
	}

	async fetch(request) {
		const go = await this.start();
		const q = JSON.stringify({ method: request.method, url: request.url, body: request.body ? await request.text() : '' });
		for (let i = 0; i < ROUNDS; i++) {
			const result = this.run(go, q);
			if (!result.missing?.length) {
				setTimeout(() => go.tidy());
				return new Response(result.body, { status: result.status, headers: result.headers });
			}
			go.tidy();
			await Promise.all(result.missing.map(async (m) => go.put(m, new Uint8Array(await this.store.get(`${m.name}/${m.block}`)))));
		}
		throw new Error('too many rounds');
	}

	run(go, q) {
		try {
			return go.handle(q);
		} catch (error) {
			console.error(error);
			this.ctx.abort('engine crashed');
			throw error;
		}
	}
}

export default {
	fetch(request, env) {
		return env.ENGINE.get(env.ENGINE.idFromName('main'), { locationHint: 'eeur' }).fetch(request);
	}
};
