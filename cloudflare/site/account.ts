import { DurableObject } from "cloudflare:workers";
import shell from "../../dist/shell.json";
import type { Env } from "./env.ts";
import type { Marks } from "./words.ts";
import { accounts, allowance, FORGET, GRACE, type Kind, KINDS, LIVE, MOST, share, uses } from "./plans.ts";
import { cancel, checkout, portal } from "./billing.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CODE_TIME = 15 * MINUTE;
const TRIES = 5;
const PER_HOUR = 5;
const PER_DAY = 10;
const IDLE = 60 * DAY; // as in sana/pages/tietosuoja.html
const SESSION = "__Host-tili";
const LOGIN = "__Host-koodi";
const KEEP = 400 * 86_400;
const EMAIL_MAX = 254;
const ATOM = String.raw`[^\s@\p{C}"<>()\[\],;:\\]+`;
const EMAIL = new RegExp(`^${ATOM}@${ATOM}(\\.${ATOM})+$`, "u");
const TOKEN = /^[\w-]{43}$/;
const SAID: Record<string, string> = {
	ulos: "Kirjauduit ulos.",
	poistettu: "Tili ja sähköpostiosoitteesi on poistettu.",
	tilattu: "Kiitos tilauksesta! Plus tulee voimaan heti, kun Stripe on käsitellyt maksun. Päivitä sivu hetken päästä."
};
const SLOTS: Record<string, keyof Values> = { n: "note", e: "email", u: "used", d: "until" };
const encoder = new TextEncoder();

/** Values fill the slots of an account page. */
interface Values {
	note?: string;
	email?: string;
	used?: number;
	until?: string;
}

/** Bill is what Stripe says of a subscription. */
interface Bill {
	customer: string;
	subscription: string;
	status: string;
	end: number;
}

export interface User extends Pick<Row, "id" | "email" | "customer" | "subscription"> {
	live: boolean;
	paid: boolean;
	until: number;
}

/** Row is a user in the table. The rest is null before the first payment. */
type Row = {
	id: string;
	email: string;
	customer: string | null;
	subscription: string | null;
	status: string | null;
	paid_end: number | null;
};

type Mark = { kind: Kind; word: string; at: number; gone: 0 | 1 };

/** Lists are a user's words that a browser has not seen. */
type Lists = Record<Kind, Record<string, [at: number, gone: 0 | 1]>> & { who: string; cleared: Record<Kind, number>; seq: number };

// Accounts keeps users, pending logins and sessions. Every secret it is given
// is already hashed, so the table holds no code or token that works as is.
export class Accounts extends DurableObject<Env> {
	sql: SqlStorage;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.sql = ctx.storage.sql;
		this.sql.exec(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created INTEGER NOT NULL)`);
		this.sql.exec(`CREATE TABLE IF NOT EXISTS logins (id TEXT PRIMARY KEY, email TEXT NOT NULL, code TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)`);
		this.sql.exec("CREATE INDEX IF NOT EXISTS logins_by_email ON logins (email, created)");
		this.sql.exec(`CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user TEXT NOT NULL, seen INTEGER NOT NULL)`);
		this.sql.exec("CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user)");
		this.sql.exec(`CREATE TABLE IF NOT EXISTS marks (user TEXT NOT NULL, kind TEXT NOT NULL, word TEXT NOT NULL, at INTEGER NOT NULL, gone INTEGER NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (user, kind, word))`);
		this.sql.exec("CREATE INDEX IF NOT EXISTS marks_by_seq ON marks (user, seq)");
		this.sql.exec(`CREATE TABLE IF NOT EXISTS cleared (user TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user, kind))`);
		this.sql.exec(`CREATE TABLE IF NOT EXISTS games (day INTEGER NOT NULL, user TEXT NOT NULL, moves TEXT NOT NULL, PRIMARY KEY (day, user))`);
		this.sql.exec(`CREATE TABLE IF NOT EXISTS streaks (user TEXT PRIMARY KEY, days TEXT NOT NULL)`);
		for (const column of ["customer TEXT", "subscription TEXT", "status TEXT", "paid_end INTEGER", "seq INTEGER NOT NULL DEFAULT 0"]) {
			try {
				this.sql.exec(`ALTER TABLE users ADD COLUMN ${column}`);
			} catch (error: any) {
				if (!/duplicate column/i.test(error.message)) throw error;
			}
		}
	}

	one<T extends Record<string, SqlStorageValue>>(query: string, ...args: SqlStorageValue[]): T | undefined {
		return this.sql.exec<T>(query, ...args).toArray()[0];
	}

	// begin records a login unless the address has been sent too many codes.
	begin(id: string, email: string, code: string) {
		const now = Date.now();
		this.sql.exec("DELETE FROM logins WHERE created < ?", now - DAY);
		const sent = this.one<{ day: number; hour: number }>("SELECT count(*) AS day, coalesce(sum(created > ?), 0) AS hour FROM logins WHERE email = ?", now - 60 * MINUTE, email)!;
		if (sent.day >= PER_DAY || sent.hour >= PER_HOUR) return false;
		this.sql.exec("INSERT INTO logins (id, email, code, created) VALUES (?, ?, ?, ?)", id, email, code, now);
		return true;
	}

	login(id: string) {
		return this.one<{ email: string; code: string; tries: number }>("SELECT email, code, tries FROM logins WHERE id = ? AND created > ? AND tries < ?", id, Date.now() - CODE_TIME, TRIES);
	}

	pending(id: string) {
		return this.login(id)?.email ?? null;
	}

	// finish turns a login and its code into a session, making the user if
	// the address is new. A login that is used or tried too often is gone.
	finish(id: string, code: string, session: string): { gone?: true; ok?: true; email?: string } {
		const login = this.login(id);
		if (!login) return { gone: true };
		if (login.code !== code) {
			this.sql.exec("UPDATE logins SET tries = tries + 1 WHERE id = ?", id);
			return login.tries + 1 >= TRIES ? { gone: true } : { email: login.email };
		}
		const now = Date.now();
		return this.ctx.storage.transactionSync(() => {
			this.sql.exec("UPDATE logins SET tries = ? WHERE id = ?", TRIES, id);
			this.sql.exec("INSERT INTO users (id, email, created) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING", crypto.randomUUID(), login.email, now);
			const user = this.one<{ id: string }>("SELECT id FROM users WHERE email = ?", login.email)!.id;
			this.sql.exec("DELETE FROM sessions WHERE seen < ?", now - IDLE);
			this.sql.exec("INSERT INTO sessions (id, user, seen) VALUES (?, ?, ?)", session, user, now);
			return { ok: true };
		});
	}

	// who is the user a session belongs to, if it has been used lately.
	who(session: string): User | null {
		const now = Date.now();
		const found = this.one<Row & { seen: number }>(
			`SELECT users.id, users.email, users.customer, users.subscription, users.status, users.paid_end, sessions.seen
			FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.id = ?`,
			session
		);
		if (!found) return null;
		if (found.seen < now - IDLE) {
			this.sql.exec("DELETE FROM sessions WHERE id = ?", session);
			return null;
		}
		if (found.seen < now - DAY) this.sql.exec("UPDATE sessions SET seen = ? WHERE id = ?", now, session);
		const live = LIVE.includes(found.status ?? "");
		const until = found.paid_end ?? 0;
		return {
			id: found.id,
			email: found.email,
			customer: found.customer,
			subscription: found.subscription,
			live,
			paid: live && until + GRACE > now,
			until
		};
	}

	// bill records the state of a user's subscription. When a user has had
	// more than one, the end of an old one does not end the live one.
	bill(user: string, { customer, subscription, status, end }: Bill) {
		const now = this.one<Pick<Row, "subscription" | "status">>("SELECT subscription, status FROM users WHERE id = ?", user);
		if (!now) return false;
		if (now.subscription && now.subscription !== subscription && LIVE.includes(now.status ?? "") && !LIVE.includes(status)) return true;
		this.sql.exec("UPDATE users SET customer = ?, subscription = ?, status = ?, paid_end = ? WHERE id = ?", customer, subscription, status, end, user);
		return true;
	}

	// own merges the words a browser marked into a user's lists, as merge does
	// in sana/web/ts/mine.ts: the later mark of a word wins, and a
	// removal wins a tie. Each mark that changes gets the user's next seq, so
	// the browser gets back the marks newer than the seq it saw last.
	own(user: string, sent: Marks) {
		const now = Date.now();
		return this.ctx.storage.transactionSync(() => {
			const me = this.one<{ seq: number }>("SELECT seq FROM users WHERE id = ?", user);
			if (!me) return null;
			let seq = me.seq;
			const out: Lists = { who: user, cleared: { saved: 0, history: 0 }, saved: {}, history: {}, seq };
			for (const kind of KINDS) {
				const was = this.one<{ at: number }>("SELECT at FROM cleared WHERE user = ? AND kind = ?", user, kind)?.at ?? 0;
				const cleared = Math.max(was, sent.cleared[kind]);
				let changed = cleared > was;
				if (changed) this.sql.exec("INSERT INTO cleared (user, kind, at) VALUES (?, ?, ?) ON CONFLICT (user, kind) DO UPDATE SET at = excluded.at", user, kind, cleared);
				for (const [word, at, gone] of sent[kind]) {
					if (at <= cleared) continue;
					const old = this.one<Pick<Mark, "at" | "gone">>("SELECT at, gone FROM marks WHERE user = ? AND kind = ? AND word = ?", user, kind, word);
					if (old && (old.at > at || (old.at === at && old.gone >= gone))) continue;
					this.sql.exec(
						"INSERT INTO marks (user, kind, word, at, gone, seq) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user, kind, word) DO UPDATE SET at = excluded.at, gone = excluded.gone, seq = excluded.seq",
						user, kind, word, at, gone, ++seq
					);
					changed = true;
				}
				if (changed) {
					this.sql.exec("DELETE FROM marks WHERE user = ? AND kind = ? AND (at <= ? OR (gone = 1 AND at < ?))", user, kind, cleared, now - FORGET);
					this.sql.exec(
						`DELETE FROM marks WHERE user = ? AND kind = ? AND gone = 0 AND word NOT IN
						(SELECT word FROM marks WHERE user = ? AND kind = ? AND gone = 0 ORDER BY at DESC LIMIT ?)`,
						user, kind, user, kind, MOST[kind]
					);
				}
				out.cleared[kind] = cleared;
			}
			if (seq !== me.seq) this.sql.exec("UPDATE users SET seq = ? WHERE id = ?", seq, user);
			// A browser that has seen more than there is saw another account.
			const since = sent.since > seq ? 0 : sent.since;
			for (const row of this.sql.exec<Mark>("SELECT kind, word, at, gone FROM marks WHERE user = ? AND seq > ?", user, since)) {
				out[row.kind][row.word] = [row.at, row.gone];
			}
			out.seq = seq;
			return out;
		});
	}

	// play keeps the moves a user has made in a day's game. Moves can only be
	// added, so each account has one try on all its devices. It gives back the
	// moves that count, or null if the user is gone.
	play(user: string, day: number, moves: string[]) {
		return this.ctx.storage.transactionSync(() => {
			if (!this.one("SELECT 1 FROM users WHERE id = ?", user)) return null;
			this.sql.exec("DELETE FROM games WHERE day < ?", day - 1);
			const row = this.one<{ moves: string }>("SELECT moves FROM games WHERE day = ? AND user = ?", day, user);
			const was: string[] = row ? JSON.parse(row.moves) : [];
			if (moves.length <= was.length || was.some((m, i) => m !== moves[i])) return was;
			this.sql.exec("INSERT INTO games (day, user, moves) VALUES (?, ?, ?) ON CONFLICT (day, user) DO UPDATE SET moves = excluded.moves", day, user, JSON.stringify(moves));
			return moves;
		});
	}

	// streak adds days on which a user has played to those there are, and gives
	// them all, or null if the user is gone.
	streak(user: string, days: number[]) {
		return this.ctx.storage.transactionSync(() => {
			if (!this.one("SELECT 1 FROM users WHERE id = ?", user)) return null;
			const was: number[] = JSON.parse(this.one<{ days: string }>("SELECT days FROM streaks WHERE user = ?", user)?.days ?? "[]");
			const all = [...new Set([...was, ...days])].sort((a, b) => a - b);
			if (all.length > was.length) this.sql.exec("INSERT INTO streaks (user, days) VALUES (?, ?) ON CONFLICT (user) DO UPDATE SET days = excluded.days", user, JSON.stringify(all));
			return all;
		});
	}

	end(session: string, everywhere: boolean) {
		if (everywhere) this.sql.exec("DELETE FROM sessions WHERE user = (SELECT user FROM sessions WHERE id = ?)", session);
		else this.sql.exec("DELETE FROM sessions WHERE id = ?", session);
	}

	remove(session: string) {
		this.ctx.storage.transactionSync(() => {
			const user = this.one<Pick<Row, "id" | "email">>("SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.id = ?", session);
			if (!user) return;
			this.sql.exec("DELETE FROM sessions WHERE user = ?", user.id);
			this.sql.exec("DELETE FROM logins WHERE email = ?", user.email);
			this.sql.exec("DELETE FROM marks WHERE user = ?", user.id);
			this.sql.exec("DELETE FROM cleared WHERE user = ?", user.id);
			this.sql.exec("DELETE FROM games WHERE user = ?", user.id);
			this.sql.exec("DELETE FROM streaks WHERE user = ?", user.id);
			this.sql.exec("DELETE FROM users WHERE id = ?", user.id);
		});
	}
}

function base64url(bytes: ArrayBuffer | Uint8Array) {
	return btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");
}

async function digest(text: string) {
	return base64url(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

function token() {
	return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

// digits is an even draw of eight digits: 4e9 is a multiple of 1e8.
function digits() {
	const n = new Uint32Array(1);
	do crypto.getRandomValues(n);
	while (n[0] >= 4e9);
	return String(n[0] % 1e8).padStart(8, "0");
}

function cookies(request: Request) {
	const jar = new Map<string, string>();
	for (const pair of (request.headers.get("Cookie") ?? "").split(";")) {
		const at = pair.indexOf("=");
		if (at > 0) jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
	}
	return jar;
}

function secret(jar: Map<string, string>, name: string) {
	const value = jar.get(name);
	return value && TOKEN.test(value) ? value : null;
}

function cookie(name: string, value: string, seconds: number) {
	return `${name}=${value}; Max-Age=${seconds}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function guarded(headers: Headers) {
	headers.set("Cache-Control", "no-store");
	headers.set("X-Content-Type-Options", "nosniff");
	headers.set("Content-Security-Policy", "frame-ancestors 'none'");
	headers.set("Referrer-Policy", "same-origin");
	return headers;
}

function show(page: keyof typeof shell.account, { status = 200, set = [], ...values }: Values & { status?: number; set?: string[] } = {}) {
	const { parts, slots } = shell.account[page];
	const headers = guarded(new Headers({ "Content-Type": "text/html; charset=utf-8" }));
	for (const c of set) headers.append("Set-Cookie", c);
	return new Response(
		parts.reduce((html, part, i) => html + escape(String(values[SLOTS[slots[i - 1]]] ?? "")) + part),
		{ status, headers }
	);
}

function date(ms: number) {
	const d = new Date(ms + 2 * 3_600_000);
	return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`;
}

// own is the page of a signed-in user, with how much of today's AI
// allowance they have used.
async function own(env: Env, me: User, note = "", status = 200) {
	const used = await uses(env, me).used();
	return show(me.paid ? "ownPlus" : "ownFree", {
		note,
		email: me.email,
		used: share(used, allowance(me)),
		until: date(me.until),
		status
	});
}

function go(to: string, set: string[] = []) {
	const headers = guarded(new Headers({ Location: to }));
	for (const c of set) headers.append("Set-Cookie", c);
	return new Response(null, { status: 303, headers });
}

async function form(request: Request) {
	const length = Number(request.headers.get("Content-Length"));
	if (!(length <= 4096)) return new URLSearchParams();
	return new URLSearchParams(await request.text());
}

async function mail(env: Env, to: string, code: string) {
	const shown = `${code.slice(0, 4)} ${code.slice(4)}`;
	await env.EMAIL.send({
		to,
		from: { email: env.MAIL_FROM, name: "aaropus" },
		subject: `Kirjautumiskoodisi on ${shown}`,
		text: `Kirjautumiskoodisi aaropukseen on\n\n    ${shown}\n\nKoodi on voimassa ${CODE_TIME / MINUTE} minuuttia. Jos et pyytänyt koodia, voit jättää tämän viestin huomiotta.\n\n-- \naaropus\n`
	});
}

async function slow(env: Env, request: Request) {
	const who = request.headers.get("CF-Connecting-IP") ?? "anyone";
	return !(await env.LOGINS.limit({ key: who })).success;
}

const BUSY = "Liian monta yritystä. Odota hetki ja yritä uudestaan.";

async function signIn(request: Request, env: Env) {
	if (await slow(env, request)) return show("signIn", { note: BUSY, status: 429 });
	const email = ((await form(request)).get("email") ?? "").trim().normalize("NFC").toLowerCase();
	if (email.length > EMAIL_MAX || !EMAIL.test(email)) return show("signIn", { note: "Tarkista sähköpostiosoite.", email: email.slice(0, EMAIL_MAX), status: 400 });
	const login = token();
	const code = digits();
	if (!(await accounts(env).begin(await digest(login), email, await digest(login + code)))) {
		return show("signIn", { note: "Tähän osoitteeseen on lähetetty liian monta koodia. Yritä myöhemmin uudestaan.", email, status: 429 });
	}
	try {
		await mail(env, email, code);
	} catch (error) {
		console.error(error);
		return show("signIn", { note: "Koodin lähettäminen ei onnistunut. Tarkista osoite tai yritä hetken päästä uudestaan.", email, status: 503 });
	}
	return go("/tili/koodi", [cookie(LOGIN, login, CODE_TIME / 1000)]);
}

async function enter(request: Request, env: Env, jar: Map<string, string>) {
	const login = secret(jar, LOGIN);
	if (!login) return go("/tili");
	if (await slow(env, request)) return show("code", { note: BUSY, email: (await accounts(env).pending(await digest(login))) ?? "", status: 429 });
	const code = ((await form(request)).get("code") ?? "").replace(/\s/g, "");
	const session = token();
	const done = /^\d{8}$/.test(code)
		? await accounts(env).finish(await digest(login), await digest(login + code), await digest(session))
		: await accounts(env).finish(await digest(login), "", "");
	if (done.gone) return show("signIn", { note: "Koodi vanheni tai sitä yritettiin liian monta kertaa. Pyydä uusi koodi.", status: 400, set: [cookie(LOGIN, "", 0)] });
	if (!done.ok) return show("code", { note: "Koodi ei ole oikein.", email: done.email, status: 400 });
	return go("/tili", [cookie(SESSION, session, KEEP), cookie(LOGIN, "", 0)]);
}

// user is the signed-in user of a request, or null.
export async function user(request: Request, env: Env): Promise<User | null> {
	const session = secret(cookies(request), SESSION);
	return session ? accounts(env).who(await digest(session)) : null;
}

// account answers /tili and the paths under it, or returns null for any other.
export async function account(request: Request, env: Env, url: URL) {
	const path = url.pathname;
	const post = request.method === "POST";
	if (!["/tili", "/tili/koodi", "/tili/ulos", "/tili/poista", "/tili/tilaa", "/tili/hallitse"].includes(path)) return null;
	if (!post && request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } });
	if (post && request.headers.get("Origin") !== url.origin) return new Response("forbidden", { status: 403, headers: guarded(new Headers()) });
	const jar = cookies(request);
	const session = secret(jar, SESSION);
	if (path === "/tili") {
		if (post) return signIn(request, env);
		const me = session ? await accounts(env).who(await digest(session)) : null;
		const note = SAID[url.search.slice(1)] ?? "";
		if (me) return own(env, me, note);
		return show("signIn", { note, set: session ? [cookie(SESSION, "", 0)] : [] });
	}
	if (path === "/tili/koodi") {
		if (post) return enter(request, env, jar);
		const login = secret(jar, LOGIN);
		const email = login ? await accounts(env).pending(await digest(login)) : null;
		return email ? show("code", { email }) : go("/tili");
	}
	if (!post) return go("/tili");
	const fields = await form(request);
	if (path === "/tili/ulos") {
		if (session) await accounts(env).end(await digest(session), fields.get("kaikki") === "1");
		return go("/tili?ulos", [cookie(SESSION, "", 0)]);
	}
	const me = session ? await accounts(env).who(await digest(session)) : null;
	if (!session || !me) return go("/tili");
	if (path === "/tili/tilaa" || path === "/tili/hallitse") {
		try {
			if (path === "/tili/tilaa" && !me.live) return go(await checkout(env, me, fields.get("kausi") === "v", url.origin));
			if (me.customer) return go(await portal(env, me, url.origin));
		} catch (error) {
			console.error(error);
			return own(env, me, "Stripeen ei juuri nyt saatu yhteyttä. Yritä hetken päästä uudestaan.", 503);
		}
		return go("/tili");
	}
	if (fields.get("varma") !== "1") return go("/tili");
	if (me.live && me.subscription) {
		try {
			await cancel(env, me.subscription);
		} catch (error) {
			console.error(error);
			return own(env, me, "Tilauksen peruminen ei onnistunut, joten tiliä ei poistettu. Yritä hetken päästä uudestaan.", 503);
		}
	}
	await accounts(env).remove(await digest(session));
	return go("/tili?poistettu", [cookie(SESSION, "", 0)]);
}
