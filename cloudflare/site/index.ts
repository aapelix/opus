import { DurableObject } from "cloudflare:workers";
import { Store } from "../store.ts";
import shell from "../../dist/shell.json";
import * as ai from "./ai.ts";
import { translation } from "./translate.ts";
import { account } from "./account.ts";
import { webhook } from "./billing.ts";
import { own } from "./words.ts";
import type { Env } from "./env.ts";
import { report } from "./report.ts";
import { type Slots, toForm, toMeaning } from "./link.ts";
import { game, streak } from "./game.ts";

export { Budget } from "./ai.ts";
export { Accounts } from "./account.ts";

const PATIENCE = 1000;
const ETAG = `W/"${shell.version}"`;
const encoder = new TextEncoder();
const pages: Record<string, string> = {
	"/": "etusivu",
	"/tietoa": "tietoa",
	"/tietosuoja": "tietosuoja",
	"/ehdot": "ehdot",
	"/tyhmennys": "tyhmennys",
	"/tyhmennys/kasin": "tyhmennys-kasin",
	"/arpoja": "arpoja",
	"/arpoja/lause": "arpoja-lause",
	"/kaannos": "kaannos",
	"/oikoluku": "oikoluku",
	"/omat": "omat",
	"/pahkina": "pahkina",
	"/sanat": "sanat",
	"/tilastot": "tilastot"
};

// tasks are the AI tools. They all share one daily allowance; see sana/web/ts/ai.ts.
const tasks: Record<string, ai.Task> = { "/api/translate": translation };

export class Library extends DurableObject<Env> {
	store: Store;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.store = new Store(ctx.storage, env.ASSETS, "_/", shell.files);
	}

	async read(name: string) {
		if (!this.store.current) await this.ctx.storage.setAlarm(Date.now());
		return this.store.get(name);
	}

	async alarm() {
		let wait = 5_000;
		try {
			if (await this.store.fill()) return;
			wait = 0;
		} catch (error) {
			console.error(error);
		}
		await this.ctx.storage.setAlarm(Date.now() + wait);
	}
}

const asset = (env: Env, name: string) => env.ASSETS.fetch(`https://site/_/${name}`);

async function read(env: Env, name: string): Promise<ArrayBuffer> {
	const library = env.LIBRARY.get(env.LIBRARY.idFromName("main"), { locationHint: "eeur" });
	let timer: number | null = null;
	const late = new Promise<never>((_, fail) => (timer = setTimeout(fail, PATIENCE, new Error("library: too slow"))));
	try {
		return await Promise.race([library.read(name), late]);
	} catch (error) {
		console.error(error);
	} finally {
		clearTimeout(timer);
	}
	const response = await asset(env, name);
	if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
	return response.arrayBuffer();
}

function page(body: BodyInit, seconds = 300, type = "text/html; charset=utf-8") {
	return new Response(body, {
		headers: { "Content-Type": type, "Cache-Control": `public, max-age=${seconds}`, "X-Content-Type-Options": "nosniff", ETag: ETAG }
	});
}

function redirect(to: string, status = 302) {
	return new Response(null, { status, headers: { Location: to, "Cache-Control": "public, max-age=300" } });
}

function missing() {
	return new Response(shell.missing, {
		status: 404,
		headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" }
	});
}

function shard(key: string) {
	let h = 0x811c9dc5;
	for (const b of encoder.encode(key)) h = Math.imul(h ^ b, 0x01000193);
	return (h >>> 0) % shell.packs;
}

async function word(env: Env, lemma: string, asked: URLSearchParams, origin: string) {
	const key = lemma
		.trim()
		.toLowerCase()
		.replace(/[\u2010\u2011]/g, "-");
	const pack = new Uint8Array(await read(env, `w/${shard(key)}`));
	const end = pack.indexOf(10);
	const index = JSON.parse(new TextDecoder().decode(pack.subarray(0, end)));
	if (!Object.hasOwn(index, key)) return redirect(`/s?q=${encodeURIComponent(lemma)}`);
	const [at, size] = index[key];
	const body = new Blob([pack.subarray(end + 1 + at, end + 1 + at + size)]).stream().pipeThrough(new DecompressionStream("gzip"));
	const [d, w, p, main] = (await new Response(body).text()).split("\0");
	const form = asked.get("muoto");
	const note = form ? await searched(env, key, form, origin) : "";
	const slots = toMeaning(toForm({ t: w, d, w, p, q: "", m: main }, form ?? "", note), asked.get("merkitys"));
	return page(
		shell.word.parts.reduce((html, part, i) => html + slots[shell.word.slots[i - 1] as keyof Slots] + part),
		note === undefined ? 0 : 300
	);
}

async function searched(env: Env, lemma: string, form: string, origin: string) {
	try {
		const response = await engine(env, new Request(`${origin}/api/form/${encodeURIComponent(lemma)}/${encodeURIComponent(form)}`));
		return response.ok ? await response.text() : "";
	} catch (error) {
		console.error(error);
	}
}

async function sitemap(env: Env, name: string) {
	const response = await asset(env, `page/${name}`);
	if (!response.ok) return missing();
	return page(await response.arrayBuffer(), 3600, name.endsWith(".txt") ? "text/plain; charset=utf-8" : "application/xml");
}

async function engine(env: Env, request: Request) {
	const response = await env.ENGINE.fetch(request);
	if (response.status >= 500) throw new Error(`engine: HTTP ${response.status}`);
	return response;
}

async function ask(env: Env, request: Request) {
	const again = request.clone();
	const response = await engine(env, request).catch((error) => {
		console.error(error);
		return engine(env, again);
	});
	const out = new Response(response.body, response);
	out.headers.delete("Cloudflare-CDN-Cache-Control");
	return out;
}

function failed(request: Request, error: unknown) {
	console.error(error);
	const html = !new URL(request.url).pathname.startsWith("/api/");
	return new Response(html ? shell.missing.replace(/<main([^>]*)>.*<\/main>/s, "<main$1><h1>Haku ei juuri nyt toimi</h1><p>Yritä hetken päästä uudestaan.</p></main>") : "unavailable", {
		status: 503,
		headers: { "Content-Type": html ? "text/html; charset=utf-8" : "text/plain", "Cache-Control": "no-store", "Retry-After": "5" }
	});
}

async function route(request: Request, env: Env) {
	const url = new URL(request.url);
	const path = url.pathname;
	if (Object.hasOwn(tasks, path)) return ai.ask(request, env, tasks[path]);
	if (path === "/api/ai") return ai.usage(request, env);
	if (path === "/api/stripe") return webhook(request, env);
	if (path === "/api/omat") return own(request, env);
	if (path === "/api/virhe") return report(request, env);
	if (path === "/api/pahkina") return game(request, env, read);
	if (path === "/api/pahkina/putki") return streak(request, env);
	if (path.startsWith("/tili")) {
		const answer = await account(request, env, url);
		if (answer) return answer;
	}
	if (path.startsWith("/api/")) return path.startsWith("/api/form/") ? missing() : ask(env, request);
	if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
	if (path.startsWith("/w/") && path.length > 3 && !path.slice(3).includes("/")) {
		let lemma: string;
		try {
			lemma = decodeURIComponent(path.slice(3));
		} catch {
			return missing();
		}
		return word(env, lemma, url.searchParams, url.origin);
	}
	if (path === "/s") return ask(env, request);
	if (path === "/esimerkit") return url.search ? ask(env, request) : page(await read(env, "page/esimerkit"));
	if (Object.hasOwn(pages, path)) return page(await read(env, `page/${pages[path]}`));
	if (/^\/(robots\.txt|sitemap\.xml|sitemap\/\d+\.xml)$/.test(path)) return sitemap(env, path.slice(1).replace("/", "-"));
	if (/[^/]\/+$/.test(path) && !path.startsWith("//")) return redirect(path.replace(/\/+$/, "") + url.search, 301);
	return missing();
}

export default {
	async fetch(request: Request, env: Env) {
		try {
			const response = await route(request, env);
			const etag = response.headers.get("ETag");
			if (etag && request.headers.get("If-None-Match")?.includes(etag)) {
				response.body?.cancel();
				return new Response(null, { status: 304, headers: response.headers });
			}
			return response;
		} catch (error) {
			return failed(request, error);
		}
	}
};
