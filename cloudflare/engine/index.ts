import { DurableObject } from "cloudflare:workers";
import { Store } from "../store.ts";
import { Wasm } from "./wasm.ts";
import wasm from "../../dist/engine.wasm";
import data from "../../dist/data.json";

const ROUNDS = 40;
const AWAKE = 60_000;

interface Env {
	ENGINE: DurableObjectNamespace<Engine>;
	ASSETS: Fetcher;
}

export class Engine extends DurableObject<Env> {
	store: Store;
	ready?: Promise<Wasm>;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.store = new Store(ctx.storage, env.ASSETS, "", data.files);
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
		const engine = new Wasm(wasm, data, (name) => this.store.peek(name));
		await this.store.each(engine.parts(), async ({ name, at }) => engine.put(at, await this.store.get(name)));
		engine.start();
		return engine;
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

	async fetch(request: Request) {
		const engine = await this.start();
		const { pathname, search } = new URL(request.url);
		const body = request.body ? await request.text() : "";
		for (let i = 0; i < ROUNDS; i++) {
			const answer = this.run(engine, request.method, pathname + search, body);
			if (!answer.missing) return new Response(answer.body, answer);
			await this.store.each(answer.missing, (name) => this.store.get(name));
		}
		throw new Error("too many rounds");
	}

	run(engine: Wasm, ...ask: Parameters<Wasm["handle"]>) {
		try {
			return engine.handle(...ask);
		} catch (error) {
			console.error(error);
			this.ctx.abort("engine crashed");
			throw error;
		}
	}
}

export default {
	fetch(request: Request, env: Env) {
		return env.ENGINE.get(env.ENGINE.idFromName("main"), { locationHint: "eeur" }).fetch(request);
	}
};
