import shell from "../../dist/shell.json";
import { type User, user } from "./account.ts";
import type { Env } from "./env.ts";
import { accounts } from "./plans.ts";

const DAY = 86_400_000;
const BODY_MAX = 1 << 16;
const MOVES_MAX = 500;
const MOVE_MAX = 200;
// FIRST is 22 December 2026, the day of the first game.
const FIRST = 20_809;
const ODD = /[\p{C}]/u;
const clock = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Helsinki" });

function reply(body: unknown, status = 200) {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

// today counts the days in Finland, where a new game comes at midnight.
export const today = (now = Date.now()) => Date.parse(clock.format(now)) / DAY;

// clean checks what a browser sent, or gives null. A game may be finished
// after midnight.
export function clean(body: any, now = today()) {
	const { day, moves, who } = body ?? {};
	const fits = (m: unknown) => typeof m === "string" && m.length <= MOVE_MAX && !ODD.test(m);
	if ((day !== now && day !== now - 1) || !Array.isArray(moves) || moves.length > MOVES_MAX || !moves.every(fits)) return null;
	return { day: day as number, moves: moves as string[], who };
}

// cleanDays gives the days of a streak that can have had a game. The clock of
// a browser may be ahead.
export function cleanDays(body: any, now = today()) {
	const { days, who } = body ?? {};
	if (!Array.isArray(days)) return null;
	return { days: [...new Set<number>(days)].filter((d) => Number.isInteger(d) && d >= FIRST && d <= now), who };
}

async function sent<T>(request: Request, clean: (body: unknown) => T | null): Promise<T | null> {
	if (Number(request.headers.get("Content-Length") ?? 0) > BODY_MAX) return null;
	const text = await request.text();
	try {
		return text.length > BODY_MAX ? null : clean(JSON.parse(text));
	} catch {
		return null;
	}
}

type Posted<T> = { refused: Response; me?: undefined; body?: undefined } | { refused?: undefined; me: User; body: T };

// posted gives the signed-in user and what their browser sent, or the reply
// that refuses it.
async function posted<T extends { who?: unknown }>(request: Request, env: Env, key: string, clean: (body: unknown) => T | null): Promise<Posted<T>> {
	if (request.headers.get("Origin") !== new URL(request.url).origin) return { refused: reply({ error: "forbidden" }, 403) };
	const me = await user(request, env);
	if (!me) return { refused: reply({ error: "signed out" }, 401) };
	if (!(await env.SYNCS.limit({ key: `${key}:${me.id}` })).success) return { refused: reply({ error: "busy" }, 429) };
	const body = await sent(request, clean);
	if (!body) return { refused: reply({ error: "bad request" }, 400) };
	// A page left open may have the moves of someone who has signed out.
	if (body.who && body.who !== me.id) return { refused: reply({ error: "someone else" }, 409) };
	return { me, body };
}

const allow = (methods: string) => new Response(null, { status: 405, headers: { Allow: methods } });

// game answers /api/pahkina. GET gives the day's game and the moves the
// signed-in user has made in it, or null for them when signed out. POST adds
// moves and gives back those that count.
export async function game(request: Request, env: Env, read: (env: Env, name: string) => Promise<ArrayBuffer>) {
	if (request.method === "GET") {
		const me = await user(request, env);
		const day = today();
		const [file, moves] = await Promise.all([read(env, `game/${day % shell.days}`), me && accounts(env).play(me.id, day, [])]);
		return reply({ day, game: JSON.parse(new TextDecoder().decode(file)), moves, who: me?.id });
	}
	if (request.method !== "POST") return allow("GET, POST");
	const { refused, me, body } = await posted(request, env, "game", clean);
	if (refused) return refused;
	const moves = await accounts(env).play(me.id, body.day, body.moves);
	return moves ? reply({ moves }) : reply({ error: "signed out" }, 401);
}

// streak answers /api/pahkina/putki. POST adds days the user has played and
// gives back all of them.
export async function streak(request: Request, env: Env) {
	if (request.method !== "POST") return allow("POST");
	const { refused, me, body } = await posted(request, env, "streak", cleanDays);
	if (refused) return refused;
	const days = await accounts(env).streak(me.id, body.days);
	return days ? reply({ days, who: me.id }) : reply({ error: "signed out" }, 401);
}
