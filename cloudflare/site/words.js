import { user } from './account.js';
import { accounts, KINDS, MOST } from './plans.js';

const BODY_MAX = 1 << 20;
const WORD_MAX = 100;
const AHEAD = 86_400_000;
const ODD = /[\p{C}]/u;

function reply(body, status = 200) {
	return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

const count = (n) => Number.isSafeInteger(n) && n > 0;

// clean checks what a browser sent and puts it in the shape Accounts.own
// takes, or gives null.
export function clean(body, now = Date.now()) {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
	const latest = now + AHEAD;
	const out = { since: count(body.since) ? body.since : 0, cleared: {} };
	for (const kind of KINDS) {
		const cleared = body.cleared?.[kind];
		out.cleared[kind] = count(cleared) ? Math.min(cleared, latest) : 0;
		const list = body[kind] ?? {};
		if (typeof list !== 'object' || Array.isArray(list)) return null;
		const items = Object.entries(list);
		if (items.length > 2 * MOST[kind]) return null;
		out[kind] = [];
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
export async function own(request, env) {
	if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
	if (request.headers.get('Origin') !== new URL(request.url).origin) return reply({ error: 'forbidden' }, 403);
	let me;
	try {
		me = await user(request, env);
	} catch (error) {
		console.error(error);
		return reply({ error: 'unavailable' }, 503);
	}
	if (!me) return reply({ error: 'signed out' }, 401);
	if (!(await env.SYNCS.limit({ key: me.id })).success) return reply({ error: 'busy' }, 429);
	const length = Number(request.headers.get('Content-Length') ?? 0);
	if (length > BODY_MAX) return reply({ error: 'too large' }, 413);
	const text = await request.text();
	if (text.length > BODY_MAX) return reply({ error: 'too large' }, 413);
	let sent;
	try {
		sent = clean(JSON.parse(text));
	} catch {}
	if (!sent) return reply({ error: 'bad request' }, 400);
	const got = await accounts(env).own(me.id, sent);
	return got ? reply(got) : reply({ error: 'signed out' }, 401);
}
