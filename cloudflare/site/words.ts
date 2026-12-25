import { type User, user } from "./account.ts";
import { type Kind, type Lists, fields, reply } from "./api.ts";
import type { Env } from "./env.ts";
import { accounts, KINDS, MOST } from "./plans.ts";

const BODY_MAX = 1 << 20;
const WORD_MAX = 100;
const AHEAD = 86_400_000;
const ODD = /[\p{C}]/u;

const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

// Marks are the words a browser sends: when each was marked, and 1 if it was
// removed.
export type Marks = Record<Kind, [word: string, at: number, gone: 0 | 1][]> & { since: number; cleared: Record<Kind, number> };

// clean checks what a browser sent and puts it in the shape Accounts.own
// takes, or gives null.
export function clean(body: unknown, now = Date.now()): Marks | null {
	if (!body || typeof body !== "object" || Array.isArray(body)) return null;
	const { since, cleared: times, ...lists } = fields(body);
	const latest = now + AHEAD;
	const out: Marks = { since: count(since) ? since : 0, cleared: { saved: 0, history: 0 }, saved: [], history: [] };
	for (const kind of KINDS) {
		const cleared = fields(times)[kind];
		out.cleared[kind] = count(cleared) ? Math.min(cleared, latest) : 0;
		const list = lists[kind] ?? {};
		if (typeof list !== "object" || Array.isArray(list)) return null;
		const items = Object.entries(list);
		if (items.length > 2 * MOST[kind]) return null;
		for (const [word, mark] of items) {
			if (!word.trim() || word.length > WORD_MAX || ODD.test(word) || !Array.isArray(mark)) return null;
			const [at, gone] = mark;
			if (!count(at) || (gone !== 0 && gone !== 1)) return null;
			out[kind].push([word, Math.min(at, latest), gone]);
		}
	}
	return out;
}

// own answers POST /api/omat: it merges the words a browser sends into the
// signed-in user's lists and gives back what changed since the browser last
// synced.
export async function own(request: Request, env: Env) {
	if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
	if (request.headers.get("Origin") !== new URL(request.url).origin) return reply({ error: "forbidden" }, 403);
	let me: User | null;
	try {
		me = await user(request, env);
	} catch (error) {
		console.error(error);
		return reply({ error: "unavailable" }, 503);
	}
	if (!me) return reply({ error: "signed out" }, 401);
	if (!(await env.SYNCS.limit({ key: me.id })).success) return reply({ error: "busy" }, 429);
	const length = Number(request.headers.get("Content-Length") ?? 0);
	if (length > BODY_MAX) return reply({ error: "too large" }, 413);
	const text = await request.text();
	if (text.length > BODY_MAX) return reply({ error: "too large" }, 413);
	let sent: Marks | null | undefined;
	try {
		sent = clean(JSON.parse(text));
	} catch {}
	if (!sent) return reply({ error: "bad request" }, 400);
	// To the types of the call to another object, a pair is a list of any length.
	const got = (await accounts(env).own(me.id, sent)) as Lists | null;
	return got ? reply<Lists>(got) : reply({ error: "signed out" }, 401);
}
