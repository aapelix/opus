import shell from "../../dist/shell.json";
import { user } from "./account.js";
import { accounts } from "./plans.js";

const DAY = 86_400_000;
const BODY_MAX = 1 << 16;
const MOVES_MAX = 500;
const MOVE_MAX = 200;
const ODD = /[\p{C}]/u;
const clock = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Helsinki" });

function reply(body, status = 200) {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

// today counts the days in Finland, where a new game comes at midnight.
export const today = (now = Date.now()) => Date.parse(clock.format(now)) / DAY;

// clean checks what a browser sent, or gives null. A game may be finished
// after midnight.
export function clean(body, now = today()) {
	const { day, moves, who } = body ?? {};
	const fits = (m) => typeof m === "string" && m.length <= MOVE_MAX && !ODD.test(m);
	if ((day !== now && day !== now - 1) || !Array.isArray(moves) || moves.length > MOVES_MAX || !moves.every(fits)) return null;
	return { day, moves, who };
}

async function sent(request) {
	if (Number(request.headers.get("Content-Length") ?? 0) > BODY_MAX) return null;
	const text = await request.text();
	try {
		return text.length > BODY_MAX ? null : clean(JSON.parse(text));
	} catch {
		return null;
	}
}

// game answers /api/pahkina. GET gives the day's game and the moves the
// signed-in user has made in it, or null for them when signed out. POST adds
// moves and gives back those that count.
export async function game(request, env, read) {
	const post = request.method === "POST";
	if (!post && request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
	if (post && request.headers.get("Origin") !== new URL(request.url).origin) return reply({ error: "forbidden" }, 403);
	const me = await user(request, env);
	if (!post) {
		const day = today();
		const [file, moves] = await Promise.all([read(env, `game/${day % shell.days}`), me && accounts(env).play(me.id, day, [])]);
		return reply({ day, game: JSON.parse(new TextDecoder().decode(file)), moves, who: me?.id });
	}
	if (!me) return reply({ error: "signed out" }, 401);
	if (!(await env.SYNCS.limit({ key: `game:${me.id}` })).success) return reply({ error: "busy" }, 429);
	const body = await sent(request);
	if (!body) return reply({ error: "bad request" }, 400);
	// A page left open may have the moves of someone who has signed out.
	if (body.who && body.who !== me.id) return reply({ error: "someone else" }, 409);
	const moves = await accounts(env).play(me.id, body.day, body.moves);
	return moves ? reply({ moves }) : reply({ error: "signed out" }, 401);
}
