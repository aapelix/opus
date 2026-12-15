import wasm from '../../dist/engine.wasm';
import data from '../../dist/data.json';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ROUNDS = 40;
const PATIENCE = 10_000;
const GARBAGE_KB = 6 * 1024;

let ready;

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

class Engine {
	constructor() {
		const imports = wasi(() => this.go.memory);
		for (const { name } of WebAssembly.Module.imports(wasm)) imports[name] ??= () => 52;
		this.go = new WebAssembly.Instance(wasm, { wasi_snapshot_preview1: imports }).exports;
		this.go._initialize();
	}

	write(text) {
		const b = encoder.encode(text);
		const at = this.go.input(b.length) >>> 0;
		new Uint8Array(this.go.memory.buffer, at, b.length).set(b);
	}

	async fill(at, size, response) {
		if (!response.ok) throw new Error(`data: HTTP ${response.status}`);
		let done = 0;
		for await (const chunk of response.body) {
			new Uint8Array(this.go.memory.buffer, at + done, chunk.length).set(chunk);
			done += chunk.length;
		}
		if (done !== size) throw new Error(`data: ${done} bytes instead of ${size}`);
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

const asset = (env, name) => env.ASSETS.fetch(`https://data/${name}`);

async function boot(env) {
	const engine = new Engine();
	await Promise.all(
		data.hot.map(async (name, i) => {
			const response = await asset(env, name);
			const size = data.sizes[name];
			await engine.fill(engine.go.file(i, size) >>> 0, size, response);
		})
	);
	engine.write(JSON.stringify({ version: data.version, sizes: data.sizes }));
	engine.go.start();
	return engine;
}

function start(env, ctx) {
	if (!ready) {
		const mine = boot(env);
		ready = mine;
		mine.catch(() => {
			if (ready === mine) ready = undefined;
		});
		ctx.waitUntil(mine);
	}
	return ready;
}

async function answer(env, ctx, request) {
	const url = new URL(request.url);
	let engine = await Promise.race([start(env, ctx), new Promise((done) => setTimeout(done, PATIENCE))]);
	if (!engine) {
		ready = undefined;
		engine = await start(env, ctx);
	}
	if (url.pathname === '/warm') return new Response(null, { status: 204 });
	const q = JSON.stringify({ method: request.method, url: request.url, body: request.body ? await request.text() : '' });
	for (let i = 0; i < ROUNDS; i++) {
		let result;
		try {
			result = engine.handle(q);
		} catch (error) {
			ready = undefined;
			throw error;
		}
		if (!result.missing?.length) {
			ctx.waitUntil(new Promise((done) => setTimeout(done)).then(() => engine.tidy()));
			return new Response(result.body, { status: result.status, headers: result.headers });
		}
		engine.tidy();
		await Promise.all(
			result.missing.map(async (m) => {
				const response = await asset(env, `${m.name}/${m.block}`);
				if (!response.ok) throw new Error(`data: HTTP ${response.status}`);
				engine.put(m, new Uint8Array(await response.arrayBuffer()));
			})
		);
	}
	throw new Error('too many rounds');
}

export default {
	async fetch(request, env, ctx) {
		return answer(env, ctx, request);
	}
};
