/**
 * Putki: the days on which the user has played Pähkinä, kept in this browser
 * and, when they are signed in, in their account too. A day is a number as in
 * cloudflare/site/game.ts.
 */

import type { Streak } from "../../../cloudflare/site/api.ts";
import { recall, send, store } from "./dom.ts";

interface Kept {
	/** who has the account the days are of. */
	who?: string;
	days: number[];
}

const KEY = "sana-putki";
const DAY = 86_400_000;
const about = document.querySelector('a[href="/pahkina"] .about');
const usual = about?.textContent ?? "";
const wall = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Helsinki", dateStyle: "short", timeStyle: "medium" });
/** here is the time a clock in Finland shows, as if it were UTC. */
const here = (at: number) => Date.parse(`${wall.format(at).replace(" ", "T")}Z`);
const today = () => Math.floor(here(Date.now()) / DAY);

/** left tells how many milliseconds a day has left. */
function left(day: number): number {
	const end = (day + 1) * DAY;
	return end - (here(end) - end) - Date.now();
}

function read(): Kept {
	const s = recall<Kept>(KEY);
	return Array.isArray(s?.days) ? { who: s.who, days: s.days.filter(Number.isInteger) } : { days: [] };
}

function write(s?: Kept): void {
	store(KEY, s);
	remind();
}

const join = (a: number[], b: number[]) => [...new Set([...a, ...b])].sort((x, y) => x - y);
const played = () => read().days;

/**
 * add marks a day as played, and tells if it was not. A page left open by
 * someone who has signed out does not add to the days of another.
 */
function add(day: number, who?: string): boolean {
	const s = read();
	if (s.days.includes(day) || (who && who !== s.who)) return false;
	write({ ...s, days: join(s.days, [day]) });
	return true;
}

/**
 * run counts the days in a row up to today, or to yesterday if today is still
 * to be played, and the most there have been.
 */
function run(days: number[], now: number) {
	let [best, n] = [0, 0];
	const ends = new Map<number, number>();
	for (const day of days) {
		n = ends.has(day - 1) ? n + 1 : 1;
		ends.set(day, n);
		best = Math.max(best, n);
	}
	return { now: ends.get(now) ?? ends.get(now - 1) ?? 0, best, all: days.length };
}

/** sync joins the days here and in the account. It is false if that should be tried again. */
async function sync(): Promise<boolean> {
	try {
		const res = await send("/api/pahkina/putki", read(), { keepalive: true });
		if (res.status === 409) {
			// These are of someone who has signed out.
			write({ days: [] });
			return sync();
		}
		if (res.status === 401) return true;
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const got: Streak = await res.json();
		write({ who: got.who, days: join(got.days, played()) });
		return true;
	} catch (error) {
		console.error("Could not save the streak.", error);
		return false;
	}
}

const forget = () => write();

/** remind tells on the front page of a streak that ends if today is not played. */
function remind(): void {
	if (!about) return;
	const days = played();
	const { now } = run(days, today());
	const due = now > 1 && !days.includes(today());
	about.textContent = due ? `Jatka ${now} päivän putkea` : usual;
	about.classList.toggle("due", due);
}

export const api = { today, left, played, add, run, sync, forget };

// The script of the game is a file of its own.
declare global {
	var streak: typeof api;
}
globalThis.streak = api;
remind();
window.addEventListener("pageshow", (e) => e.persisted && remind());
window.addEventListener("storage", (e) => e.key === KEY && remind());
