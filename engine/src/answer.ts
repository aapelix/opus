/** Answers the requests that the site sends to the engine. */

import type { App } from "./app.ts";
import type { Hint } from "./hints.ts";
import { browse, search, searched, suggestions, wholeNumber } from "./pages.ts";
import { type Part, type RandomWord, randomSentence, randomWords } from "./random.ts";
import { check, type Issue } from "./spell.ts";
import { tell, type Told } from "./tell.ts";
import { runes } from "./text.ts";

type Headers = Record<string, string>;

const NO_SNIFF = { "X-Content-Type-Options": "nosniff" };
const HTML = { "Content-Type": "text/html; charset=utf-8" };
const JSON_TYPE = { "Content-Type": "application/json" };
const PLAIN = { "Content-Type": "text/plain; charset=utf-8" };
const PRIVATE = { "Cache-Control": "no-store" };
const EDGE = { "Cloudflare-CDN-Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" };
const MINUTES = { "Cache-Control": "public, max-age=300", ...EDGE };
const HOUR = { "Cache-Control": "public, max-age=3600", ...EDGE };

export const LONGEST_BODY = 1 << 20;
const LONGEST_TEXT = 10_000;
/** NUMBERS are the parts of a body that are numbers. */
const NUMBERS = ["seed", "amount", "tone", "rude"] as const;

type Body = Record<(typeof NUMBERS)[number], number> & { text: string; seen: number[] };

/** Answers are what is said to what is posted. The scripts of the pages read it by the same types. */
export interface Answers {
	"/api/spell": Issue[];
	"/api/funny": Told;
	"/api/hints": Hint[];
}

function answer(status: number, body: string, ...headers: Headers[]): Response {
	return new Response(body, { status, headers: Object.assign({}, NO_SNIFF, ...headers) });
}

const json = <T>(value: T) => answer(200, JSON.stringify(value), JSON_TYPE, PRIVATE);
const missing = (app: App) => answer(404, app.pages.missing, HTML, { "Cache-Control": "public, max-age=60" });

/** handle answers a request for an address, which is without its host. */
export async function handle(app: App, method: string, address: string, body = ""): Promise<Response> {
	const at = `${address}?`.indexOf("?");
	const path = address.slice(0, at);
	return method === "POST" ? post(app, path, body) : get(app, path, new URLSearchParams(address.slice(at)));
}

async function get(app: App, path: string, query: URLSearchParams): Promise<Response> {
	const param = (name: string) => query.get(name) ?? "";
	const page = (body: string) => answer(200, body, HTML, MINUTES, { ETag: `W/"${app.version}"` });
	switch (path) {
		case "/s": {
			const found = search(app, param("q"));
			if ("page" in found) return page(found.page);
			return answer(302, `<a href="${found.to}">Found</a>.\n\n`, HTML, MINUTES, { Location: found.to });
		}
		case "/esimerkit":
			return page(await browse(app, param("q"), param("lahde"), param("jarj"), param("sivu")));
		case "/api/sanoja": {
			const words = randomWords(app, param("luokka"), param("harvinaisia") !== "", wholeNumber(param("n")) ?? 5, seed(param("siemen")));
			const def = (word: string) => app.defs.of(app.ix, word)?.text ?? "";
			return json<RandomWord[]>(words.map(({ word, id }) => ({ word, def: id === undefined ? "" : def(word), page: id !== undefined })));
		}
		case "/api/lause":
			return json<Part[]>(randomSentence(app, param("pituus"), seed(param("siemen"))));
		case "/api/suggest":
			return answer(200, suggestions(app, param("q")), HTML, HOUR);
	}
	const asked = form(path);
	return asked ? answer(200, searched(app, ...asked), HTML, HOUR) : missing(app);
}

async function post(app: App, path: string, body: string): Promise<Response> {
	const answers: { [P in keyof Answers]: (q: Body) => Answers[P] | Promise<Answers[P]> } = {
		"/api/spell": (q) => check(app.ix, app.words, q.text),
		"/api/funny": (q) => tell(app, q),
		"/api/hints": (q) => app.hints.of(q.text),
	};
	if (!isIn(answers, path)) return missing(app);
	const q = body.length > LONGEST_BODY ? undefined : read(body);
	if (body.length > LONGEST_BODY || (q && runes(q.text) > LONGEST_TEXT)) return answer(413, "too large\n", PLAIN, PRIVATE);
	if (!q) return answer(400, "bad request\n", PLAIN, PRIVATE);
	return json(await answers[path](q));
}

const isIn = <T extends object>(all: T, key: PropertyKey): key is keyof T => Object.hasOwn(all, key);

/** read reads a body, in which all is optional, or gives nothing if something in it is wrong. */
function read(body: string): Body | undefined {
	try {
		const given = JSON.parse(body) ?? {};
		if (typeof given !== "object" || Array.isArray(given)) return;
		const q = { text: given.text ?? "", seen: given.seen ?? [] } as Body;
		for (const name of NUMBERS) q[name] = given[name] ?? 0;
		const isRight = typeof q.text === "string" && q.text.isWellFormed() && NUMBERS.every((name) => Number.isInteger(q[name]));
		return isRight && Array.isArray(q.seen) && q.seen.every(Number.isInteger) ? q : undefined;
	} catch {
		return;
	}
}

/** seed reads the number that decides what is drawn. */
function seed(s: string): bigint {
	return wholeNumber(s) === undefined ? 0n : BigInt(s.replace("+", ""));
}

/** form reads the lemma and form from an address like /api/form/kissa/kissan. */
function form(path: string): [string, string] | undefined {
	const [, lemma, form] = path.match(/^\/api\/form\/([^/]+)\/([^/]+)$/) ?? [];
	try {
		return lemma ? [decodeURIComponent(lemma), decodeURIComponent(form)] : undefined;
	} catch {
		return;
	}
}
