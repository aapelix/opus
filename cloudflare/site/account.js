import { DurableObject } from 'cloudflare:workers';
import shell from '../../dist/shell.json';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CODE_TIME = 15 * MINUTE;
const TRIES = 5;
const PER_HOUR = 5;
const PER_DAY = 10;
const IDLE = 60 * DAY;
const SESSION = '__Host-tili';
const LOGIN = '__Host-koodi';
const KEEP = 400 * 86_400;
const EMAIL_MAX = 254;
const ATOM = String.raw`[^\s@\p{C}"<>()\[\],;:\\]+`;
const EMAIL = new RegExp(`^${ATOM}@${ATOM}(\\.${ATOM})+$`, 'u');
const TOKEN = /^[\w-]{43}$/;
const SAID = { ulos: 'Kirjauduit ulos.', poistettu: 'Tili ja sähköpostiosoitteesi on poistettu.' };
const encoder = new TextEncoder();

// Accounts keeps users, pending logins and sessions. Every secret it is given
// is already hashed, so the table holds no code or token that works as is.
export class Accounts extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		this.sql = ctx.storage.sql;
		this.sql.exec(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created INTEGER NOT NULL)`);
		this.sql.exec(`CREATE TABLE IF NOT EXISTS logins (id TEXT PRIMARY KEY, email TEXT NOT NULL, code TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)`);
		this.sql.exec('CREATE INDEX IF NOT EXISTS logins_by_email ON logins (email, created)');
		this.sql.exec(`CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user TEXT NOT NULL, seen INTEGER NOT NULL)`);
		this.sql.exec('CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user)');
	}

	one(query, ...args) {
		return this.sql.exec(query, ...args).toArray()[0];
	}

	// begin records a login unless the address has been sent too many codes.
	begin(id, email, code) {
		const now = Date.now();
		this.sql.exec('DELETE FROM logins WHERE created < ?', now - DAY);
		const sent = this.one('SELECT count(*) AS day, coalesce(sum(created > ?), 0) AS hour FROM logins WHERE email = ?', now - 60 * MINUTE, email);
		if (sent.day >= PER_DAY || sent.hour >= PER_HOUR) return false;
		this.sql.exec('INSERT INTO logins (id, email, code, created) VALUES (?, ?, ?, ?)', id, email, code, now);
		return true;
	}

	login(id) {
		return this.one('SELECT email, code, tries FROM logins WHERE id = ? AND created > ? AND tries < ?', id, Date.now() - CODE_TIME, TRIES);
	}

	pending(id) {
		return this.login(id)?.email ?? null;
	}

	// finish turns a login and its code into a session, making the user if
	// the address is new. A login that is used or tried too often is gone.
	finish(id, code, session) {
		const login = this.login(id);
		if (!login) return { gone: true };
		if (login.code !== code) {
			this.sql.exec('UPDATE logins SET tries = tries + 1 WHERE id = ?', id);
			return login.tries + 1 >= TRIES ? { gone: true } : { email: login.email };
		}
		const now = Date.now();
		return this.ctx.storage.transactionSync(() => {
			this.sql.exec('UPDATE logins SET tries = ? WHERE id = ?', TRIES, id);
			this.sql.exec('INSERT INTO users (id, email, created) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING', crypto.randomUUID(), login.email, now);
			const user = this.one('SELECT id FROM users WHERE email = ?', login.email).id;
			this.sql.exec('DELETE FROM sessions WHERE seen < ?', now - IDLE);
			this.sql.exec('INSERT INTO sessions (id, user, seen) VALUES (?, ?, ?)', session, user, now);
			return { ok: true };
		});
	}

	// who is the user a session belongs to, if it has been used lately.
	who(session) {
		const now = Date.now();
		const found = this.one('SELECT users.id, users.email, sessions.seen FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.id = ?', session);
		if (!found) return null;
		if (found.seen < now - IDLE) {
			this.sql.exec('DELETE FROM sessions WHERE id = ?', session);
			return null;
		}
		if (found.seen < now - DAY) this.sql.exec('UPDATE sessions SET seen = ? WHERE id = ?', now, session);
		return { id: found.id, email: found.email };
	}

	end(session, everywhere) {
		if (everywhere) this.sql.exec('DELETE FROM sessions WHERE user = (SELECT user FROM sessions WHERE id = ?)', session);
		else this.sql.exec('DELETE FROM sessions WHERE id = ?', session);
	}

	remove(session) {
		this.ctx.storage.transactionSync(() => {
			const user = this.one('SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.id = ?', session);
			if (!user) return;
			this.sql.exec('DELETE FROM sessions WHERE user = ?', user.id);
			this.sql.exec('DELETE FROM logins WHERE email = ?', user.email);
			this.sql.exec('DELETE FROM users WHERE id = ?', user.id);
		});
	}
}

function accounts(env) {
	return env.ACCOUNTS.get(env.ACCOUNTS.idFromName('main'), { locationHint: 'eeur' });
}

function base64url(bytes) {
	return btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}

async function digest(text) {
	return base64url(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

function token() {
	return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

// digits is an even draw of eight digits: 4e9 is a multiple of 1e8.
function digits() {
	const n = new Uint32Array(1);
	do crypto.getRandomValues(n);
	while (n[0] >= 4e9);
	return String(n[0] % 1e8).padStart(8, '0');
}

function cookies(request) {
	const jar = new Map();
	for (const pair of (request.headers.get('Cookie') ?? '').split(';')) {
		const at = pair.indexOf('=');
		if (at > 0) jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
	}
	return jar;
}

function secret(jar, name) {
	const value = jar.get(name);
	return value && TOKEN.test(value) ? value : null;
}

function cookie(name, value, seconds) {
	return `${name}=${value}; Max-Age=${seconds}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

const escape = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function guarded(headers) {
	headers.set('Cache-Control', 'no-store');
	headers.set('X-Content-Type-Options', 'nosniff');
	headers.set('Content-Security-Policy', "frame-ancestors 'none'");
	headers.set('Referrer-Policy', 'same-origin');
	return headers;
}

function show(page, { note = '', email = '', status = 200, set = [] } = {}) {
	const slots = [escape(note), escape(email)];
	const headers = guarded(new Headers({ 'Content-Type': 'text/html; charset=utf-8' }));
	for (const c of set) headers.append('Set-Cookie', c);
	return new Response(
		shell.account[page].reduce((html, part, i) => html + slots[i - 1] + part),
		{ status, headers }
	);
}

function go(to, set = []) {
	const headers = guarded(new Headers({ Location: to }));
	for (const c of set) headers.append('Set-Cookie', c);
	return new Response(null, { status: 303, headers });
}

async function form(request) {
	const length = Number(request.headers.get('Content-Length'));
	if (!(length <= 4096)) return new URLSearchParams();
	return new URLSearchParams(await request.text());
}

async function mail(env, to, code) {
	const shown = `${code.slice(0, 4)} ${code.slice(4)}`;
	await env.EMAIL.send({
		to,
		from: { email: env.MAIL_FROM, name: 'aaropus' },
		subject: `Kirjautumiskoodisi on ${shown}`,
		text: `Kirjautumiskoodisi aaropukseen on\n\n    ${shown}\n\nKoodi on voimassa ${CODE_TIME / MINUTE} minuuttia. Jos et pyytänyt koodia, voit jättää tämän viestin huomiotta.\n\n-- \naaropus\n`
	});
}

async function slow(env, request) {
	const who = request.headers.get('CF-Connecting-IP') ?? 'anyone';
	return !(await env.LOGINS.limit({ key: who })).success;
}

const BUSY = 'Liian monta yritystä. Odota hetki ja yritä uudestaan.';

async function signIn(request, env) {
	if (await slow(env, request)) return show('signIn', { note: BUSY, status: 429 });
	const email = ((await form(request)).get('email') ?? '').trim().normalize('NFC').toLowerCase();
	if (email.length > EMAIL_MAX || !EMAIL.test(email)) return show('signIn', { note: 'Tarkista sähköpostiosoite.', email: email.slice(0, EMAIL_MAX), status: 400 });
	const login = token();
	const code = digits();
	if (!(await accounts(env).begin(await digest(login), email, await digest(login + code)))) {
		return show('signIn', { note: 'Tähän osoitteeseen on lähetetty liian monta koodia. Yritä myöhemmin uudestaan.', email, status: 429 });
	}
	try {
		await mail(env, email, code);
	} catch (error) {
		console.error(error);
		return show('signIn', { note: 'Koodin lähettäminen ei onnistunut. Tarkista osoite tai yritä hetken päästä uudestaan.', email, status: 503 });
	}
	return go('/tili/koodi', [cookie(LOGIN, login, CODE_TIME / 1000)]);
}

async function enter(request, env, jar) {
	const login = secret(jar, LOGIN);
	if (!login) return go('/tili');
	if (await slow(env, request)) return show('code', { note: BUSY, email: (await accounts(env).pending(await digest(login))) ?? '', status: 429 });
	const code = ((await form(request)).get('code') ?? '').replace(/\s/g, '');
	const session = token();
	const done = /^\d{8}$/.test(code)
		? await accounts(env).finish(await digest(login), await digest(login + code), await digest(session))
		: await accounts(env).finish(await digest(login), '', '');
	if (done.gone) return show('signIn', { note: 'Koodi vanheni tai sitä yritettiin liian monta kertaa. Pyydä uusi koodi.', status: 400, set: [cookie(LOGIN, '', 0)] });
	if (!done.ok) return show('code', { note: 'Koodi ei ole oikein.', email: done.email, status: 400 });
	return go('/tili', [cookie(SESSION, session, KEEP), cookie(LOGIN, '', 0)]);
}

// user is the signed-in user of a request, or null.
export async function user(request, env) {
	const session = secret(cookies(request), SESSION);
	return session ? accounts(env).who(await digest(session)) : null;
}

// account answers /tili and the paths under it, or returns null for any other.
export async function account(request, env, url) {
	const path = url.pathname;
	const post = request.method === 'POST';
	if (!['/tili', '/tili/koodi', '/tili/ulos', '/tili/poista'].includes(path)) return null;
	if (!post && request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, POST' } });
	if (post && request.headers.get('Origin') !== url.origin) return new Response('forbidden', { status: 403, headers: guarded(new Headers()) });
	const jar = cookies(request);
	const session = secret(jar, SESSION);
	if (path === '/tili') {
		if (post) return signIn(request, env);
		const me = session ? await accounts(env).who(await digest(session)) : null;
		if (me) return show('own', { email: me.email });
		return show('signIn', { note: SAID[url.search.slice(1)] ?? '', set: session ? [cookie(SESSION, '', 0)] : [] });
	}
	if (path === '/tili/koodi') {
		if (post) return enter(request, env, jar);
		const login = secret(jar, LOGIN);
		const email = login ? await accounts(env).pending(await digest(login)) : null;
		return email ? show('code', { email }) : go('/tili');
	}
	if (!post) return go('/tili');
	const fields = await form(request);
	if (path === '/tili/ulos') {
		if (session) await accounts(env).end(await digest(session), fields.get('kaikki') === '1');
		return go('/tili?ulos', [cookie(SESSION, '', 0)]);
	}
	if (fields.get('varma') !== '1') return go('/tili');
	if (session) await accounts(env).remove(await digest(session));
	return go('/tili?poistettu', [cookie(SESSION, '', 0)]);
}
