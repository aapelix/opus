/**
 * Omat sanat: the words a user saves and the words they have looked at, kept
 * in this browser and, when they are signed in, synced to their account. Each
 * word has a mark [time, gone]; the later mark wins, so removing a word is a
 * mark too. Clearing a list removes every word marked before it. A sync sends
 * the words marked here since the last one, and gets back what changed in the
 * account since the account's count seq it last saw.
 */

import type { Kind, Lists as Given, Mark } from "../../../cloudflare/site/api.ts";
import { $$, look, make, onceShown, recall, send, store } from "./dom.ts";
import { event } from "./event.ts";
import { offer, whenEmpty } from "./search.ts";

export type { Kind };
type Marks = Record<string, Mark>;

interface Lists extends Given {
	/** out has the words that the account is still to be told of. */
	out: Record<Kind, Record<string, 1>>;
	rev: number;
	synced: number;
	due: number;
}

const MINE = "sana-omat";
const SIGNED = "sana-tili";
const GAME = "sana-pahkina"; // as in game.ts
const NO_HISTORY = "sana-ei-historiaa";
const KINDS: Kind[] = ["saved", "history"];
const MOST = { saved: 5000, history: 200 };
const FORGET = 180 * 86_400_000;
const SETTLE = { saved: 1500, history: 300_000 };
const STALE = 600_000;
const BACK_OFF = 60_000;
let syncing: Promise<boolean> | undefined;
let syncTimer: ReturnType<typeof setTimeout>;

const blank = (): Lists => ({
	saved: {},
	history: {},
	cleared: { saved: 0, history: 0 },
	out: { saved: {}, history: {} },
	rev: 0,
	synced: 0,
	due: 0,
	seq: 0,
	who: "",
});

function load(): Lists {
	const s = recall<Lists>(MINE);
	return s && typeof s === "object" ? merge(s, s) : blank();
}

const changedHere = () => dispatchEvent(new Event("mine"));

function save(s: Lists): void {
	store(MINE, s);
	changedHere();
}

const valid = (m: Mark) => Array.isArray(m) && Number.isFinite(m[0]) && (m[1] === 0 || m[1] === 1);

/** merge joins the lists of b into a, keeping the rest of a. */
function merge(a: Lists, b: Partial<Lists>): Lists {
	const out: Lists = { ...blank(), ...a, cleared: { saved: 0, history: 0 }, out: { saved: { ...a.out?.saved }, history: { ...a.out?.history } } };
	for (const k of KINDS) {
		const cleared = Math.max(+a.cleared?.[k] || 0, +b.cleared?.[k]! || 0);
		const all: Marks = {};
		for (const side of [a[k], b[k]]) {
			for (const [w, m] of Object.entries(side ?? {})) {
				const o = all[w];
				if (valid(m) && (!o || m[0] > o[0] || (m[0] === o[0] && m[1] > o[1]))) all[w] = m;
			}
		}
		out.cleared[k] = cleared;
		out[k] = tidy(k, all, cleared);
		for (const w of Object.keys(out.out[k])) if (!out[k][w]) delete out.out[k][w];
	}
	return out;
}

/** tidy drops the words marked before the list was cleared, removals that are old, and the oldest words past the most a list keeps. */
function tidy(kind: Kind, all: Marks, cleared: number): Marks {
	const old = Date.now() - FORGET;
	const kept = Object.entries(all).filter(([, m]) => m[0] > cleared && !(m[1] && m[0] < old));
	const live = kept.filter(([, m]) => !m[1]).sort((x, y) => y[1][0] - x[1][0]);
	return Object.fromEntries([...kept.filter(([, m]) => m[1]), ...live.slice(0, MOST[kind])]);
}

function changed(s: Lists, kind: Kind): void {
	s.rev++;
	const due = Date.now() + SETTLE[kind];
	s.due = s.due ? Math.min(s.due, due) : due;
	save(s);
	schedule(s);
}

function mark(kind: Kind, word: string, gone: boolean): void {
	const s = load();
	const at = Math.max(Date.now(), (s[kind][word]?.[0] ?? 0) + 1);
	s[kind][word] = [at, gone ? 1 : 0];
	s[kind] = tidy(kind, s[kind], s.cleared[kind]);
	s.out[kind][word] = 1;
	changed(s, kind);
}

function clearAll(kind: Kind): void {
	const s = load();
	s.cleared[kind] = Date.now();
	s[kind] = tidy(kind, s[kind], s.cleared[kind]);
	changed(s, "saved");
}

const words = (kind: Kind) =>
	Object.entries(load()[kind])
		.filter(([, m]) => !m[1])
		.sort((x, y) => y[1][0] - x[1][0])
		.map(([word, m]) => ({ word, at: m[0] }));

function saved(word: string): boolean {
	const m = load().saved[word];
	return !!m && !m[1];
}

const flag = (name: string, on: boolean) => store(name, on ? 1 : undefined);
const flagged = (name: string) => recall(name) === 1;
const signedIn = () => flagged(SIGNED);
const keepsHistory = () => !flagged(NO_HISTORY);
const keepHistory = (on: boolean) => flag(NO_HISTORY, !on);

const pick = (all: Marks, which: object): Marks => Object.fromEntries(Object.keys(which).flatMap((w) => (all[w] ? [[w, all[w]]] : [])));
const same = (a?: Mark, b?: Mark) => a?.[0] === b?.[0] && a?.[1] === b?.[1];

function schedule(s = load()): void {
	clearTimeout(syncTimer);
	if (signedIn() && s.due) syncTimer = setTimeout(sync, Math.max(0, s.due - Date.now()));
}

/** exchange sends the words marked here to the account and keeps what comes back. Words marked again while it runs stay to be sent. */
async function exchange(): Promise<boolean> {
	const sent = load();
	const [saved, history] = KINDS.map((k) => pick(sent[k], sent.out[k]));
	const res = await send("/api/omat", { since: sent.seq, cleared: sent.cleared, saved, history });
	if (res.status === 401) flag(SIGNED, false);
	if (!res.ok) return false;
	const got: Given = await res.json();
	const now = load();
	const s = merge(now, got);
	for (const k of KINDS) for (const w of Object.keys(sent.out[k])) if (same(sent[k][w], now[k][w])) delete s.out[k][w];
	if (now.who && now.who !== got.who) {
		// Another account: it gets every word of this browser.
		for (const k of KINDS) for (const w of Object.keys(s[k])) s.out[k][w] = 1;
		s.due = Date.now();
	} else if (now.rev === sent.rev) s.due = 0;
	save({ ...s, who: got.who, seq: got.seq, synced: Date.now() });
	return true;
}

function sync(): Promise<boolean> {
	clearTimeout(syncTimer);
	if (!signedIn() || document.prerendering) return Promise.resolve(false);
	syncing ??= exchange()
		.catch((error) => {
			console.error("Could not sync saved words.", error);
			return false;
		})
		.then((ok) => {
			syncing = undefined;
			const s = load();
			if (!ok && s.due) {
				s.due = Date.now() + BACK_OFF;
				save(s);
			}
			schedule(s);
			return ok;
		});
	return syncing;
}

/** moveGame puts the moves of the day's game that are only in this browser in the account, and tells if none are left to lose. */
async function moveGame(): Promise<boolean> {
	try {
		const body = localStorage.getItem(GAME);
		if (!body) return true;
		const res = await send("/api/pahkina", recall(GAME) ?? null);
		// They may also be of an old day or of someone else.
		const done = res.ok || res.status === 400 || res.status === 409;
		if (done && localStorage.getItem(GAME) === body) localStorage.removeItem(GAME);
		return done;
	} catch (error) {
		console.error("Could not save the game.", error);
		return false;
	}
}

function forget(): void {
	for (const key of [SIGNED, MINE, GAME]) store(key);
	streak.forget();
	changedHere();
}

function stars(root: ParentNode = document): void {
	for (const b of $$<HTMLButtonElement>("[data-save]", root)) {
		const word = b.dataset.save!;
		const on = saved(word);
		b.hidden = false;
		b.ariaPressed = `${on}`;
		b.title = on ? "Tallennettu" : "Tallenna";
		b.onclick = () => {
			mark("saved", word, on);
			if (!on) event("word saved");
			stars(root);
		};
	}
}

function ago(at: number): string {
	const day = (t: number) => new Date(t).toDateString();
	if (day(at) === day(Date.now())) return "tänään";
	if (day(at) === day(Date.now() - 86_400_000)) return "eilen";
	const d = new Date(at);
	return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
}

/** recent shows the words looked at last under an empty search box. */
function recent(): void {
	const rows = words("history").slice(0, 6);
	offer(
		rows.map(({ word, at }, i) => {
			const a = Object.assign(look(word, ""), { id: `suggest-${i}`, role: "option", ariaSelected: "false", tabIndex: -1 });
			a.append(make("b", {}, word), make("span", {}, `katsottu ${ago(at)}`));
			return a;
		}),
	);
}

/** leaving keeps the words, game and streak of an account from staying in a browser that signs out of it, once they are safe in the account. */
function leaving(form: HTMLFormElement | null, first: () => Promise<boolean>): void {
	form?.addEventListener("submit", async (e) => {
		if (form.dataset.sent) return;
		e.preventDefault();
		form.dataset.sent = "1";
		if (await first()) forget();
		form.requestSubmit(e.submitter);
	});
}

function account(): void {
	const isIn = document.querySelector("[data-tili]") !== null;
	if (isIn && !signedIn()) {
		flag(SIGNED, true);
		sync();
		moveGame();
		streak.sync();
	} else if (!isIn) flag(SIGNED, false);
	leaving(document.querySelector("#leave"), async () => (!load().due || (await sync())) && (await moveGame()) && streak.sync());
	leaving(document.querySelector("#remove"), async () => true);
}

function start(): void {
	const word = document.querySelector<HTMLElement>(".word [data-save]")?.dataset.save;
	if (word && keepsHistory()) mark("history", word, false);
	if (location.pathname === "/tili") account();
	const s = load();
	if (signedIn() && (Date.now() - s.synced > STALE || location.pathname === "/omat")) sync();
	else schedule(s);
}

export const api = { words, mark, clearAll, signedIn, keepsHistory, keepHistory, ago };

// The scripts of single pages are files of their own.
declare global {
	var mine: typeof api;
}
globalThis.mine = api;
whenEmpty(recent);
stars();
window.addEventListener("mine", () => stars());
window.addEventListener("storage", (e) => e.key === MINE && changedHere());
window.addEventListener("pageshow", (e) => e.persisted && changedHere());
onceShown(start);
