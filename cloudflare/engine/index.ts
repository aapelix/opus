import { DurableObject } from "cloudflare:workers";
import { handle, LONGEST_BODY } from "../../engine/src/answer.ts";
import { App } from "../../engine/src/app.ts";
import { Store } from "../store.ts";
import data from "../../dist/data.json";

const AWAKE = 60_000;

// warm asks some of everything about a new sentence. Code that no one has used
// for a while is slow at first, and this way no reader is the first.
async function warm(app: App) {
	const drawn: { text: string }[] = await (await handle(app, "GET", `/api/lause?siemen=${Date.now()}`)).json();
	const text = drawn.map((part) => part.text).join("");
	const typos = text.replace(/(\p{L}{3})\p{L}/gu, "$1");
	const [word, typo] = [text, typos].map((s) => encodeURIComponent(s.split(" ").sort((a, b) => b.length - a.length)[0]));
	for (const q of [word, typo]) for (const path of ["/s", "/api/suggest", "/esimerkit"]) await handle(app, "GET", `${path}?q=${q}`);
	const body = JSON.stringify({ text, sentence: text, word: decodeURIComponent(word) });
	for (const path of ["marks", "funny", "alternatives"]) await handle(app, "POST", `/api/${path}`, body);
	await handle(app, "POST", "/api/spell", JSON.stringify({ text: typos }));
}

// textOf reads a body, but no further than to where it is too long, so that
// it can't fill the memory.
async function textOf(body: ReadableStream<Uint8Array>) {
	const decoder = new TextDecoder();
	let text = "";
	for await (const part of body) {
		text += decoder.decode(part, { stream: true });
		if (text.length > LONGEST_BODY) return text;
	}
	return text + decoder.decode();
}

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
			const app = await this.start();
			wait = (await this.store.fill()) ? AWAKE : 0;
			if (wait) await warm(app);
		} catch (error) {
			console.error(error);
		}
		await this.ctx.storage.setAlarm(Date.now() + wait);
	}

	async fetch(request: Request) {
		const app = await this.start();
		const { pathname, search } = new URL(request.url);
		return handle(app, request.method, pathname + search, request.body ? await textOf(request.body) : "");
	}
}

export default {
	fetch(request: Request, env: Env) {
		return env.ENGINE.get(env.ENGINE.idFromName("main"), { locationHint: "eeur" }).fetch(request);
	}
};
