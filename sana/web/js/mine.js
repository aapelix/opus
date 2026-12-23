// Omat sanat: the words a user saves and the words they have looked at, kept
// in this browser and, when they are signed in, synced to their account. Each
// word has a mark [time, gone]; the later mark wins, so removing a word is a
// mark too. Clearing a list removes every word marked before it. A sync
// sends the words marked here since the last one, and gets back what changed
// in the account since the account's count seq it last saw.
const MINE = "sana-omat";
const SIGNED = "sana-tili";
const GAME = "sana-pahkina"; // as in game.js
const NO_HISTORY = "sana-ei-historiaa";
const KINDS = ["saved", "history"];
const MOST = { saved: 5000, history: 200 };
const FORGET = 180 * 86_400_000;
const SETTLE = { saved: 1500, history: 300_000 };
const STALE = 600_000;
const BACK_OFF = 60_000;
let syncing;
let syncTimer;

function blank() {
	return {
		saved: {},
		history: {},
		cleared: { saved: 0, history: 0 },
		out: { saved: {}, history: {} },
		rev: 0,
		synced: 0,
		due: 0,
		seq: 0,
		who: ""
	};
}

function load() {
	try {
		const s = JSON.parse(localStorage.getItem(MINE));
		if (s && typeof s === "object") return merge(blank(), s, s);
	} catch {}
	return blank();
}

function store(s) {
	try {
		localStorage.setItem(MINE, JSON.stringify(s));
	} catch {}
	dispatchEvent(new Event("mine"));
}

const valid = (m) =>
	Array.isArray(m) && Number.isFinite(m[0]) && (m[1] === 0 || m[1] === 1);

// merge joins the lists of b into a, keeping the rest of a, or of from.
function merge(a, b, from = a) {
	const out = { ...blank(), ...from, cleared: {} };
	out.out = { saved: { ...from.out?.saved }, history: { ...from.out?.history } };
	for (const k of KINDS) {
		const cleared = Math.max(+a.cleared?.[k] || 0, +b.cleared?.[k] || 0);
		const all = {};
		for (const side of [a[k], b[k]]) {
			for (const [w, m] of Object.entries(side ?? {})) {
				const o = all[w];
				if (valid(m) && (!o || m[0] > o[0] || (m[0] === o[0] && m[1] > o[1])))
					all[w] = m;
			}
		}
		out.cleared[k] = cleared;
		out[k] = tidy(k, all, cleared);
		for (const w of Object.keys(out.out[k])) if (!out[k][w]) delete out.out[k][w];
	}
	return out;
}

// tidy drops the words marked before the list was cleared, removals that
// are old, and the oldest words past the most a list keeps.
function tidy(kind, all, cleared) {
	const now = Date.now();
	const out = {};
	const live = [];
	for (const [w, m] of Object.entries(all)) {
		if (m[0] <= cleared || (m[1] && m[0] < now - FORGET)) continue;
		if (m[1]) out[w] = m;
		else live.push([w, m]);
	}
	live.sort((x, y) => y[1][0] - x[1][0]);
	for (const [w, m] of live.slice(0, MOST[kind])) out[w] = m;
	return out;
}

function changed(s, kind) {
	s.rev++;
	const due = Date.now() + SETTLE[kind];
	s.due = s.due ? Math.min(s.due, due) : due;
	store(s);
	schedule(s);
}

function mark(kind, word, gone) {
	const s = load();
	const at = Math.max(Date.now(), (s[kind][word]?.[0] ?? 0) + 1);
	s[kind][word] = [at, gone ? 1 : 0];
	s[kind] = tidy(kind, s[kind], s.cleared[kind]);
	s.out[kind][word] = 1;
	changed(s, kind);
}

function clearAll(kind) {
	const s = load();
	s.cleared[kind] = Date.now();
	s[kind] = tidy(kind, s[kind], s.cleared[kind]);
	changed(s, "saved");
}

function words(kind) {
	return Object.entries(load()[kind])
		.filter(([, m]) => !m[1])
		.sort((x, y) => y[1][0] - x[1][0])
		.map(([word, m]) => ({ word, at: m[0] }));
}

function saved(word) {
	const m = load().saved[word];
	return !!m && !m[1];
}

function flag(name, on) {
	try {
		if (on) localStorage.setItem(name, "1");
		else localStorage.removeItem(name);
	} catch {}
}

function flagged(name) {
	try {
		return localStorage.getItem(name) === "1";
	} catch {
		return false;
	}
}

const signedIn = () => flagged(SIGNED);
const keepsHistory = () => !flagged(NO_HISTORY);
const keepHistory = (on) => flag(NO_HISTORY, !on);

const pick = (all, which) =>
	Object.fromEntries(Object.keys(which).flatMap((w) => (all[w] ? [[w, all[w]]] : [])));
const same = (a, b) => a?.[0] === b?.[0] && a?.[1] === b?.[1];

function schedule(s = load()) {
	clearTimeout(syncTimer);
	if (!signedIn() || !s.due) return;
	syncTimer = setTimeout(sync, Math.max(0, s.due - Date.now()));
}

// sync sends the words marked here to the account and keeps what comes back.
// Words marked again while it runs stay to be sent.
function sync() {
	clearTimeout(syncTimer);
	if (!signedIn() || document.prerendering) return Promise.resolve(false);
	syncing ??= (async () => {
		const sent = load();
		const body = { since: sent.seq, cleared: sent.cleared };
		for (const k of KINDS) body[k] = pick(sent[k], sent.out[k]);
		let ok = false;
		try {
			const res = await fetch("/api/omat", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body)
			});
			if (res.status === 401) flag(SIGNED, false);
			if (!res.ok) return false;
			const got = await res.json();
			const now = load();
			const s = merge(now, got);
			for (const k of KINDS)
				for (const w of Object.keys(sent.out[k]))
					if (same(sent[k][w], now[k][w])) delete s.out[k][w];
			if (now.who && now.who !== got.who) {
				// Another account: it gets every word of this browser.
				for (const k of KINDS) for (const w of Object.keys(s[k])) s.out[k][w] = 1;
				s.due = Date.now();
			} else if (now.rev === sent.rev) s.due = 0;
			s.who = got.who;
			s.seq = got.seq;
			s.synced = Date.now();
			store(s);
			ok = true;
			return true;
		} catch (error) {
			console.error("Could not sync saved words.", error);
			return false;
		} finally {
			syncing = undefined;
			const s = load();
			if (!ok && s.due) {
				s.due = Date.now() + BACK_OFF;
				store(s);
			}
			schedule(s);
		}
	})();
	return syncing;
}

// moveGame puts the moves of the day's game that are only in this browser in
// the account, and tells if none are left to lose.
async function moveGame() {
	try {
		const body = localStorage.getItem(GAME);
		if (!body) return true;
		const res = await fetch("/api/pahkina", { method: "POST", headers: { "Content-Type": "application/json" }, body });
		// They may also be of an old day or of someone else.
		const done = res.ok || res.status === 400 || res.status === 409;
		if (done && localStorage.getItem(GAME) === body) localStorage.removeItem(GAME);
		return done;
	} catch (error) {
		console.error("Could not save the game.", error);
		return false;
	}
}

function forget() {
	flag(SIGNED, false);
	try {
		localStorage.removeItem(MINE);
		localStorage.removeItem(GAME);
	} catch {}
	streak.forget();
	dispatchEvent(new Event("mine"));
}

function stars(root = document) {
	for (const b of root.querySelectorAll("[data-save]")) {
		const on = saved(b.dataset.save);
		b.hidden = false;
		b.setAttribute("aria-pressed", on);
		b.title = on ? "Tallennettu" : "Tallenna";
		b.onclick = () => {
			mark("saved", b.dataset.save, b.getAttribute("aria-pressed") === "true");
			stars(root);
		};
	}
}

function ago(at) {
	const day = (t) => new Date(t).toDateString();
	if (day(at) === day(Date.now())) return "tänään";
	if (day(at) === day(Date.now() - 86_400_000)) return "eilen";
	const d = new Date(at);
	return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
}

// recent shows the words looked at last under an empty search box.
function recent() {
	const rows = words("history")
		.slice(0, 6)
		.map((x, i) => {
			const a = document.createElement("a");
			a.id = `suggest-${i}`;
			a.setAttribute("role", "option");
			a.setAttribute("aria-selected", false);
			a.tabIndex = -1;
			a.href = `/w/${encodeURIComponent(x.word)}`;
			const b = document.createElement("b");
			b.textContent = x.word;
			const span = document.createElement("span");
			span.textContent = `katsottu ${ago(x.at)}`;
			a.append(b, span);
			return a;
		});
	list.replaceChildren(...rows);
	select(-1);
	open(rows.length > 0);
}

// leaving keeps the words, game and streak of an account from staying in a browser
// that signs out of it, once they are safe in the account.
function leaving(form, first) {
	form?.addEventListener("submit", async (e) => {
		if (form.dataset.sent) return;
		e.preventDefault();
		form.dataset.sent = "1";
		if (await first()) forget();
		form.requestSubmit(e.submitter);
	});
}

globalThis.mine = {
	words,
	saved,
	mark,
	clearAll,
	sync,
	signedIn,
	keepsHistory,
	keepHistory,
	stars,
	ago
};

function start() {
	const head = document.querySelector(".word [data-save]");
	if (head && keepsHistory()) mark("history", head.dataset.save, false);
	if (location.pathname === "/tili") {
		const account = document.querySelector("[data-tili]");
		if (account && !signedIn()) {
			flag(SIGNED, true);
			sync();
			moveGame();
			streak.sync();
		} else if (!account) flag(SIGNED, false);
		leaving($("#leave"), async () => {
			const s = load();
			return (!s.due || (await sync())) && (await moveGame()) && (await streak.sync());
		});
		leaving($("#remove"), async () => true);
	}
	const s = load();
	if (signedIn() && (Date.now() - s.synced > STALE || location.pathname === "/omat"))
		sync();
	else schedule(s);
}

// The search box may have got the focus before this script ran.
if (document.activeElement === field) field.onfocus();

stars();
addEventListener("mine", () => stars());
addEventListener("storage", (e) => {
	if (e.key === MINE) dispatchEvent(new Event("mine"));
});
addEventListener("pageshow", (e) => {
	if (e.persisted) dispatchEvent(new Event("mine"));
});
if (document.prerendering)
	document.addEventListener("prerenderingchange", start, { once: true });
else start();
