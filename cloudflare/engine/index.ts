import { DurableObject } from "cloudflare:workers";
import { handle } from "../../engine/src/answer.ts";
import { App } from "../../engine/src/app.ts";
import { Store } from "../store.ts";
import data from "../../dist/data.json";

const AWAKE = 60_000;

interface Env {
	ENGINE: DurableObjectNamespace<Engine>;
	ASSETS: Fetcher;
}

export class Engine extends DurableObject<Env> {
	store: Store;
	ready?: Promise<App>;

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
		return App.open(data, (name) => this.store.get(name));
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
		const app = await this.start();
		const { pathname, search } = new URL(request.url);
		return handle(app, request.method, pathname + search, request.body ? await request.text() : "");
	}
}

export default {
	fetch(request: Request, env: Env) {
		return env.ENGINE.get(env.ENGINE.idFromName("main"), { locationHint: "eeur" }).fetch(request);
	}
};
