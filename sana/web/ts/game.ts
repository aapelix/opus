/**
 * Pähkinä: the day's game. The moves made in it are a list of strings that
 * only grows, and what is on the page comes from playing them again. They are
 * kept in this browser until they are in the account, if there is one.
 */

import type { Moves, Today } from "../../../cloudflare/site/api.ts";
import type { Issue } from "../../../engine/src/spell.ts";
import type { Sent as Game, SentRound as Round } from "../../src/game/game.ts";
import { $$, button, el, isAbort, look, make, recall, send as post, store, within, type Kid, type Props } from "./dom.ts";
import { event } from "./event.ts";

type Seen = "right" | "near" | "no";

/** Played is a round with the moves made in it. */
interface Played {
	round: Round;
	tries: string[];
	won: boolean;
	over: boolean;
}

/** Kept is what is in this browser: the moves of a day, and whose they are. */
interface Kept {
	day: number;
	moves: string[];
	who?: string;
}

const LOCAL = "sana-pahkina"; // as in mine.ts
const RETRY = 5000;
const PAUSE = 400;
const GUESSES = 6;
const TRIES = 3;
const PLAYED = 5; // words found that make a day count
const STONES = [7, 30, 50, 100, 200, 365, 500, 1000];
const KEYS = ["qwertyuiopå", "asdfghjklöä", "zxcvbnm"];
const SEEN: Record<Seen, string> = { right: "oikealla paikalla", near: "eri kohdassa", no: "ei sanassa" };
const box = el("game");
const said = el("said");

let game: Game;
let day: number;
let moves: string[] = [];
let signed = false;
let who: string | undefined;
let kept = 0;
let sending = false;
let note = "";
let draft = "";
let placed: number[] = [];
let letters: string[] = [];
let busy = false;
let answeredAt = -PAUSE;
let retry: ReturnType<typeof setTimeout>;
let again: ReturnType<typeof setTimeout>;
let drawn = "";
let ticking: ReturnType<typeof setInterval>;

const hidden = (text: string) => make("span", { className: "sr-only" }, text);
const plain = (s: string) => s.toLowerCase().replace(/,/g, "").replace(/[’´`]/g, "'").replace(/[.!?]+\s*$/, "").replace(/\s+/g, " ").trim();
const sorted = (s: string) => [...s].sort().join("");
const bag = (s: string) => plain(s).split(" ").sort().join(" ");
const { today } = streak;

const local = () => recall<Kept>(LOCAL);

function stored(): string[] {
	const s = local();
	return s?.day === day && Array.isArray(s.moves) ? s.moves.filter((m) => typeof m === "string") : [];
}

/**
 * keep writes the moves down, with whose they are if they are of an account,
 * or forgets them when they are safe in it. Another tab may have a later day.
 */
function keep(): void {
	const at = local()?.day;
	if (at && at > day) return;
	store(LOCAL, signed && kept >= moves.length ? undefined : { day, moves, who });
}

/**
 * send adds the new moves to the account. The account may have others, made
 * on another device, and then those count.
 */
async function send(): Promise<void> {
	if (sending) return;
	sending = true;
	const on = day;
	try {
		while (on === day && signed && kept < moves.length) {
			const res = await post("/api/pahkina", { day, moves, who }, { keepalive: true });
			if (on !== day) break;
			if (res.status === 401) {
				signed = false;
				keep();
			} else if (res.status === 409) {
				// Someone else has signed in since.
				signed = false;
				await load();
			} else if (res.status === 400) {
				kept = moves.length;
			} else if (!res.ok) {
				throw new Error(`HTTP ${res.status}`);
			} else {
				const { moves: got }: Moves = await res.json();
				if (on !== day) break;
				kept = got.length;
				if (!continues(moves, got)) {
					moves = got;
					clear();
					say("Jatkoit peliä toisella laitteella.");
					count();
					draw(box.contains(document.activeElement));
				}
				keep();
			}
		}
	} catch (error) {
		console.error("Could not save the game.", error);
		clearTimeout(retry);
		retry = setTimeout(send, RETRY);
	} finally {
		sending = false;
		if (on !== day) send();
	}
}

const continues = (list: string[], start: string[]) => start.every((m, i) => m === list[i]);

function clear(): void {
	draft = "";
	placed = [];
}

function move(m: string): void {
	moves.push(m);
	keep();
	if (signed) send();
	count();
	const about = { game: "pahkina", way: game.way };
	if (moves.length === 1) event("game started", about);
	if (done()) event("game finished", { ...about, score: result()[0] });
}

function say(text: string, aloud = text): void {
	note = text;
	said.textContent = aloud;
}

type Tiled = Round & { tiles: string[] };
const isTiled = (round: Round): round is Tiled => round.tiles !== undefined;
const joint = (round: { tiles: string[] }) => (round.tiles.every((t) => [...t].length === 1) ? "" : " ");

/**
 * right tells if a move answers a round. The words of a sentence may be in
 * another order.
 */
function right(round: Round, m: string): boolean {
	if (round.answers.some((a) => plain(a) === plain(m))) return true;
	return !round.options && !round.tiles && round.answers.some((a) => a.includes(" ") && bag(a) === bag(m));
}

/**
 * fits is false of a move made before the day's game was changed, as far as
 * one can tell.
 */
function fits(round: Round, m: string): boolean {
	if (round.options) return round.options.includes(m);
	return !isTiled(round) || sorted(m) === sorted(round.tiles.join(joint(round)));
}

/** played gives the rounds so far, the last of which may be open. */
function played(): Played[] {
	const out: Played[] = [];
	let at = 0;
	for (const round of game.rounds) {
		const r: Played = { round, tries: [], won: false, over: false };
		while (at < moves.length && !r.over) {
			const m = moves[at++];
			if (m === "" && !round.options) r.over = true;
			else if (fits(round, m)) {
				r.tries.push(m);
				r.won = right(round, m);
				r.over = r.won || r.tries.length >= (round.options ? 1 : TRIES);
			}
		}
		out.push(r);
		if (!r.over) break;
	}
	return out;
}

/**
 * seen tells of each letter of a guess if it is in its place, elsewhere in
 * the word, or not in it.
 */
function seen(guess: string): Seen[] {
	const [word, got] = [[...game.word], [...guess]];
	const out = got.map((c, i): Seen => (c === word[i] ? "right" : "no"));
	const left = word.filter((c, i) => c !== got[i]);
	got.forEach((c, i) => {
		const at = left.indexOf(c);
		if (out[i] === "right" || at < 0) return;
		out[i] = "near";
		left.splice(at, 1);
	});
	return out;
}

const guesses = () => moves.filter((m) => [...m].length === [...game.word].length).slice(0, GUESSES);
const found = () => [...new Set(moves)].filter((m) => game.words.includes(m) || game.rare?.includes(m));

function done(): boolean {
	if (game.way === "guess") return guesses().includes(game.word) || guesses().length === GUESSES;
	if (game.way === "hive") return moves.includes("") || game.words.every((w) => moves.includes(w));
	const all = played();
	return all.length === game.rounds.length && all.at(-1)!.over;
}

/**
 * count adds the day to the streak once its game is over. A hive may take all
 * day, so a few words of it are enough.
 */
function count(): void {
	const enough = done() || (game.way === "hive" && found().length >= PLAYED);
	if (enough && streak.add(day, who) && signed) sync();
}

/**
 * sync brings the streak up to date with the account. What is being typed
 * stays, as only the streak is drawn again.
 */
async function sync(): Promise<void> {
	clearTimeout(again);
	if (!(await streak.sync())) {
		again = setTimeout(sync, RETRY);
		return;
	}
	count();
	if (String(streak.played()) === drawn) return;
	if (done()) draw(document.activeElement === box.querySelector(".end"));
	else box.querySelector(".alive")!.replaceWith(alive());
}

function source({ round }: Played): Kid {
	const out: Kid[] = [];
	if (round.source) out.push(round.url ? make("a", { href: round.url }, round.source) : round.source);
	if (round.lemma) out.push(make("span", {}, "Sanakirjassa: ", look(round.lemma)));
	return out.length ? make("cite", {}, ...out) : undefined;
}

function question({ round, over }: Played): Kid[] {
	const [before, after] = round.ask.split("___");
	const gap = over ? make("b", {}, round.answers[0]) : make("span", { className: "gap" }, hidden("aukko"));
	const ask = make("p", { className: "ask" }, ...(after === undefined ? [before] : [before, gap, after]));
	return [round.note ? make("p", { className: "note" }, round.note) : undefined, round.ask ? ask : undefined];
}

function answered(r: Played): Kid[] {
	const [first, ...others] = r.round.answers;
	const wrong = r.tries.filter((t) => !right(r.round, t)).map((t) => make("li", {}, hidden("Väärin: "), make("s", {}, t)));
	const last = r.tries.at(-1) ?? "";
	const own = r.won ? (r.round.answers.find((a) => plain(a) === plain(last)) ?? last) : first;
	const answer = make("li", { className: r.won ? "won" : "" }, hidden(r.won ? "Oikein: " : "Oikea vastaus: "), own);
	const more = [first, ...others].filter((a) => plain(a) !== plain(own));
	const label = r.round.tiles ? "Samoista kirjaimista saa myös" : "Myös";
	const also = more.length && !own.includes(" ") ? make("p", { className: "note" }, `${label}: ${more.join(", ")}`) : undefined;
	return [make("ul", { className: "tries" }, ...wrong, answer), also, source(r)];
}

/** answer makes a move. A second click or a held key is not another try. */
function answer(round: Round, m: string): void {
	const open = played();
	const at = open.length;
	if (performance.now() - answeredAt < PAUSE || (m && open.at(-1)!.tries.some((t) => plain(t) === plain(m)))) return;
	answeredAt = performance.now();
	move(m);
	const r = played()[at - 1];
	if (r.over) clear();
	if (r.over) say("", r.won ? "Oikein!" : `Oikea vastaus: ${round.answers[0]}`);
	else say("Ei aivan. Yritä uudestaan.");
	draw(true);
}

function choose(round: Round): Kid[] {
	return [make("ul", { className: "options" }, ...round.options!.map((o) => make("li", {}, button(o, () => answer(round, o)))))];
}

const giveUp = (round: Round) => button("Näytä vastaus", () => answer(round, ""), { className: "quiet" });

function write({ round, tries }: Played): Kid[] {
	const long = round.answers[0].includes(" ");
	const input = make(long ? "textarea" : "input", {
		id: "answer",
		value: draft || (tries.at(-1) ?? ""),
		maxLength: 200,
		autocomplete: "off" as const,
		autocapitalize: long ? "sentences" : "off",
		spellcheck: false,
		enterKeyHint: "done",
		oninput: () => (draft = input.value)
	});
	input.setAttribute("aria-label", [round.note, round.ask, "Vastaus"].filter(Boolean).join(". "));
	if (input instanceof HTMLTextAreaElement) input.rows = 2;
	const form = make("form", { className: "write" }, input, make("div", { className: "actions" }, make("button", {}, "Tarkista"), giveUp(round)));
	input.onkeydown = (e) => {
		if (e.key !== "Enter" || e.isComposing) return;
		e.preventDefault();
		if (!e.repeat) form.requestSubmit();
	};
	form.onsubmit = (e) => {
		e.preventDefault();
		const text = input.value.replace(/\s+/g, " ").replace(/\p{C}/gu, "").normalize("NFC").trim();
		if (!text) return input.focus();
		draft = text;
		answer(round, text);
	};
	return [form];
}

/**
 * build puts tiles in order: a tile goes from the lower row to the end of
 * the upper one, and back.
 */
function build(round: Tiled): Kid[] {
	const area = make("div", { className: joint(round) ? "build" : "build letters" });
	const show = (focus?: [row: string, at: number]) => {
		const left = round.tiles.map((_, i) => i).filter((i) => !placed.includes(i));
		const tile = (i: number, act: () => void, label: string) => button(round.tiles[i], act, { className: "tile", ariaLabel: `${round.tiles[i]}, ${label}` });
		const up = placed.map((i, n) => tile(i, () => (placed.splice(n, 1), show([".left", -1])), "ota pois"));
		const down = left.map((i, n) => tile(i, () => (placed.push(i), show([".left", n])), "lisää"));
		const check = button("Tarkista", () => answer(round, placed.map((i) => round.tiles[i]).join(joint(round))), { disabled: left.length > 0 });
		area.replaceChildren(
			make("div", { className: "tiles placed" }, ...up),
			make("div", { className: "tiles left" }, ...down),
			make("div", { className: "actions" }, check, button("Tyhjennä", () => ((placed = []), show([".left", 0])), { disabled: !placed.length }), giveUp(round))
		);
		if (!focus) return;
		const row = area.querySelector(focus[0])!.children as HTMLCollectionOf<HTMLElement>;
		(row[focus[1] < 0 ? row.length - 1 : Math.min(focus[1], row.length - 1)] ?? check).focus();
	};
	show();
	return [area];
}

function rounds(): Kid[] {
	return played().map((r) => {
		const way = r.over ? answered(r) : r.round.options ? choose(r.round) : isTiled(r.round) ? build(r.round) : write(r);
		const part = make("section", { className: r.over ? "round" : "round open", tabIndex: -1 }, ...question(r), ...way);
		if (!r.over && note) part.append(told());
		return part;
	});
}

const told = () => make("p", { className: "say", ariaHidden: "true" }, note);

/**
 * key makes a button that leaves the focus where it was, so that Enter on a
 * keyboard sends the word and does not press the button again.
 */
const key = (text: string, act: () => unknown, props: Props<"button"> = {}) => button(text, act, { onpointerdown: (e) => e.preventDefault(), onmousedown: (e) => e.preventDefault(), ...props });

function type(c: string): void {
	if (busy || (game.way === "guess" && [...draft].length >= [...game.word].length)) return;
	if (game.way === "hive" && (!game.word.includes(c) || draft.length >= 30)) return;
	draft += c;
	note = "";
	draw();
}

function erase(): void {
	if (busy) return;
	draft = draft.slice(0, -1);
	draw();
}

const enter = () => (game.way === "guess" ? guess() : gather());

/** known asks the dictionary about a word. A name is a word too. */
async function known(word: string): Promise<boolean> {
	const res = await post("/api/spell", { text: word });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const issues: Issue[] = await res.json();
	return !issues.some((i) => i.kind === "typo");
}

async function guess(): Promise<void> {
	const word = draft;
	if (busy) return;
	if ([...word].length < [...game.word].length) return refuse("Sana on liian lyhyt.");
	if (guesses().includes(word)) return refuse("Arvasit jo tämän.");
	busy = true;
	try {
		if (word !== game.word && !(await known(word))) return refuse("Sanaa ei löydy sanakirjasta.");
	} catch (error) {
		console.error("Could not look the word up.", error);
		return refuse("Sanaa ei voitu tarkistaa. Yritä hetken päästä uudestaan.");
	} finally {
		busy = false;
	}
	if (done() || draft !== word) return;
	clear();
	move(word);
	const told = seen(word).map((s, i) => `${[...word][i]} ${SEEN[s]}`).join(", ");
	say("", told);
	draw(true);
}

function refuse(text: string): void {
	say(text);
	draw();
}

function gather(): void {
	const word = draft;
	if (!word) return;
	const middle = game.word[0];
	const bad = [...word].length < 4 ? "Sanassa on oltava vähintään neljä kirjainta." : !word.includes(middle) ? `Sanasta puuttuu ${middle.toUpperCase()}.` : found().includes(word) ? "Löysit jo tämän." : game.words.includes(word) || game.rare?.includes(word) ? "" : "Sana ei kelpaa.";
	draft = "";
	if (bad) return refuse(`${word}: ${bad.replace(/^./, (c) => c.toLowerCase())}`);
	move(word);
	say(`${word}: hyvä!`);
	draw(true);
}

function board(): Kid {
	const [all, n] = [guesses(), [...game.word].length];
	const rows = all.map((g) => {
		const states = seen(g);
		return make("li", {}, ...[...g].map((c, i) => make("span", { className: `cell ${states[i]}` }, c, hidden(` ${SEEN[states[i]]},`))));
	});
	for (let i = all.length; i < GUESSES && !done(); i++) {
		const now = i === all.length ? [...draft] : [];
		const row = make("li", {}, ...Array.from({ length: n }, (_, k) => make("span", { className: "cell" }, now[k] ?? "")));
		if (i > all.length) row.ariaHidden = "true";
		rows.push(row);
	}
	const list = make("ol", { className: "board" }, ...rows);
	list.style.setProperty("--n", `${n}`);
	return list;
}

function keyboard(): Kid {
	const best: Record<string, Seen> = {};
	for (const g of guesses()) seen(g).forEach((s, i) => (best[g[i]] = [best[g[i]], s].includes("right") ? "right" : [best[g[i]], s].includes("near") ? "near" : "no"));
	const one = (c: string) => key(c, () => type(c), { className: best[c] ?? "", ariaLabel: best[c] ? `${c}, ${SEEN[best[c]]}` : c });
	const rows = KEYS.map((row) => [...row].map(one));
	rows[2].unshift(key("OK", enter, { className: "wide", ariaLabel: "Arvaa" }));
	rows[2].push(key("⌫", erase, { className: "wide", ariaLabel: "Poista kirjain" }));
	return make("div", { className: "keys", role: "group", ariaLabel: "Näppäimistö" }, ...rows.map((r) => make("div", {}, ...r)));
}

function guessing(): Kid[] {
	if (!done()) return [board(), told(), keyboard()];
	const won = guesses().includes(game.word);
	return [board(), make("p", { className: "ask" }, won ? "Oikein! Sana on " : "Sana oli ", look(game.word), ".")];
}

const list = (words: string[]) => make("ul", { className: "found" }, ...words.map((w) => make("li", {}, look(w))));

function hive(): Kid[] {
	const got = found();
	const mine = got.length ? [make("h3", {}, `Löysit ${got.length} ${got.length === 1 ? "sanan" : "sanaa"}`), list(got.sort((a, b) => a.localeCompare(b, "fi")))] : [];
	if (done()) {
		const rest = game.words.filter((w) => !got.includes(w));
		return [...mine, ...(rest.length ? [make("h3", {}, "Myös nämä olisivat käyneet"), list(rest)] : [])];
	}
	if (!letters.length) letters = [...game.word].slice(1);
	const middle = game.word[0];
	const one = (c: string) => key(c, () => type(c), { className: c === middle ? "middle" : "", ariaLabel: c === middle ? `${c}, pakollinen` : c });
	const comb = make("div", { className: "comb", role: "group", ariaLabel: "Kirjaimet" }, ...[...letters.slice(0, 3), middle, ...letters.slice(3)].map(one));
	const mix = () => {
		letters = letters.map((c) => ({ c, at: Math.random() })).sort((a, b) => a.at - b.at).map((x) => x.c);
		draw();
	};
	const stop = () => {
		if (!confirm("Lopetetaanko tämän päivän peli?")) return;
		clear();
		move("");
		say("");
		draw(true);
	};
	const acts = make("div", { className: "actions" }, key("Kokeile", enter), key("Pyyhi", erase), key("Sekoita", mix), button("Lopeta", stop, { className: "quiet" }));
	return [make("p", { className: "typed" }, hidden("Sana: "), draft || "\u00a0"), told(), comb, acts, ...mine];
}

const days = (n: number) => (n === 1 ? "1 päivä" : `${n} päivää`);
const short = (d: number, options: Intl.DateTimeFormatOptions) => new Date(d * 86_400_000).toLocaleDateString("fi", { timeZone: "UTC", ...options });

/**
 * result tells how the game went, without giving it away: a score, and a row
 * of squares for each guess or one for each round.
 */
function result(): string[] {
	const squares = { right: "🟩", near: "🟨", no: "⬛" };
	if (game.way === "guess") {
		const all = guesses();
		return [`${all.includes(game.word) ? all.length : "X"}/${GUESSES}`, ...all.map((g) => seen(g).map((s) => squares[s]).join(""))];
	}
	if (game.way === "hive") return [found().length === 1 ? "1 sana" : `${found().length} sanaa`];
	const all = played();
	const how = (r: Played): Seen => (!r.won ? "no" : r.tries.length > 1 ? "near" : "right");
	return [`${all.filter((r) => r.won).length}/${all.length}`, all.map((r) => squares[how(r)]).join("")];
}

async function share(now: number, tell: (text: string) => void): Promise<void> {
	const [score, ...rows] = result();
	const run = now > 1 ? [`Putki: ${days(now)}`] : [];
	const text = [`Pähkinä ${short(day, { day: "numeric", month: "numeric" })} – ${game.title} ${score}`, ...rows, ...run, `${location.origin}/pahkina`].join("\n");
	try {
		if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ text });
		await navigator.clipboard.writeText(text);
		tell("Kopioitu. Liitä se minne haluat.");
	} catch (error) {
		if (!isAbort(error)) tell("Jakaminen ei onnistunut.");
	}
}

/** week shows which of the last seven days were played. */
function week(played: number[]): Kid {
	const one = (d: number) => {
		const yes = played.includes(d);
		const name = make("span", { ariaHidden: "true" }, short(d, { weekday: "short" }));
		return make("li", { className: yes ? "yes" : "" }, name, hidden(`${short(d, { weekday: "long" })}: ${yes ? "pelattu" : "ei pelattu"}`));
	};
	return make("ol", { className: "week", ariaLabel: "Viimeiset seitsemän päivää" }, ...Array.from({ length: 7 }, (_, i) => one(today() - 6 + i)));
}

/** next tells when the next game comes, or lets one go to it. */
function next(): Kid {
	const p = make("p", { className: "note" });
	const show = () => {
		const minutes = Math.ceil(streak.left(day) / 60_000);
		if (minutes > 0) {
			p.textContent = `Uusi pähkinä tulee ${minutes >= 60 ? `${Math.floor(minutes / 60)} t ` : ""}${minutes % 60} min päästä.`;
			return;
		}
		clearInterval(ticking);
		const failed = make("span", { role: "status" });
		const play = async () => {
			failed.textContent = "";
			if (await load()) box.querySelector("h2")!.focus();
			else failed.textContent = " Pähkinää ei saatu haettua. Yritä uudestaan.";
		};
		p.replaceChildren(button("Pelaa tämän päivän pähkinä", play), failed);
	};
	ticking = setInterval(show, 10_000);
	show();
	return p;
}

function ending() {
	const all = streak.played();
	drawn = String(all);
	const { now, best, all: total } = streak.run(all, today());
	const said = make("p", { role: "status", className: "note" });
	const stone = STONES.includes(now) && all.includes(today()) ? `${days(now)} putkeen! ` : "";
	return make(
		"section",
		{ className: "end", tabIndex: -1 },
		make("h3", {}, "Valmis!"),
		make("p", { className: "run" }, make("b", {}, `${now}`), ` ${now === 1 ? "päivä" : "päivää"} putkessa`),
		week(all),
		make("p", { className: "note" }, `${stone}Pisin putki ${days(best)}, pelattu yhteensä ${days(total)}.`),
		make("div", { className: "actions" }, button("Jaa tulos", () => share(now, (text) => (said.textContent = text)))),
		said,
		next(),
		signed ? undefined : make("p", { className: "note" }, make("a", { href: "/tili" }, "Kirjaudu"), ", niin putki kulkee mukana laitteelta toiselle.")
	);
}

/** alive tells of a streak before the day's game is over. */
function alive(): HTMLElement {
	const all = streak.played();
	const { now } = streak.run(all, today());
	drawn = String(all);
	const how = game.way === "hive" ? "Löydä viisi sanaa" : "Pelaa tänään";
	const more = all.includes(day) ? "" : ` ${how}, niin se jatkuu.`;
	return make("p", { className: "note alive", hidden: day !== today() || now < 1 }, `Putki: ${days(now)}.${more}`);
}

/** draw shows the game. After a move the focus goes to what comes next. */
function draw(moved = false): void {
	clearInterval(ticking);
	const over = done();
	const date = short(day, { weekday: "long", day: "numeric", month: "numeric" });
	const body = game.way === "guess" ? guessing() : game.way === "hive" ? hive() : rounds();
	const end = over ? ending() : undefined;
	// A key that is pressed is drawn again, and keeps the focus.
	const at = box.contains(document.activeElement) ? $$("button", box).indexOf(document.activeElement as HTMLElement) : -1;
	const on = make("p", { className: "note" }, date);
	const title = make("h2", { tabIndex: -1 }, game.title);
	const run = over ? undefined : alive();
	const help = make("p", {}, game.help);
	// The help is below the keys, so that they and the word fit a phone together.
	const all = game.way !== "rounds" ? [make("div", { className: "name" }, title, on), ...body, ...(over ? [] : [help, run])] : [on, run, title, help, ...body];
	box.replaceChildren(...[...all, end].filter((k) => k !== undefined));
	if (moved && end) end.focus();
	else if (moved && game.way === "rounds") (box.querySelector<HTMLElement>("#answer") ?? box.querySelector<HTMLElement>(".open"))!.focus();
	else if (at >= 0) $$("button", box)[at]?.focus();
}

/** load gets the day's game, and tells if it did. */
async function load(): Promise<boolean> {
	try {
		const res = await fetch("/api/pahkina");
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const got: Today = await res.json();
		({ game, day } = got);
		signed = !!got.moves;
		const whose = local()?.who;
		const ours = signed && whose && whose !== got.who ? [] : stored();
		const theirs = got.moves ?? [];
		who = got.who ?? (ours.length ? whose : undefined);
		moves = continues(ours, theirs) ? ours : theirs;
		kept = theirs.length;
		keep();
		letters = [];
		clear();
		say("");
		count();
		draw();
		if (signed) {
			send();
			sync();
		}
		return true;
	} catch (error) {
		console.error("Could not load the game.", error);
		if (game) return false;
		box.replaceChildren(make("p", {}, "Pähkinää ei saatu haettua."), button("Yritä uudestaan", load));
		return false;
	}
}

window.addEventListener("keydown", (e) => {
	if (!game || game.way === "rounds" || done() || e.metaKey || e.ctrlKey || e.altKey) return;
	if (within(e, "input, textarea, select")) return;
	if (e.key === "Backspace") erase();
	else if (e.key === "Enter" && !e.repeat && !within(e, "a, button")) enter();
	else if (/^[a-zåäö]$/i.test(e.key)) type(e.key.toLowerCase());
});
window.addEventListener("storage", (e) => {
	if (e.key !== LOCAL || signed || !game || stored().length <= moves.length) return;
	moves = stored();
	clear();
	draw();
});
/** A game that is not over may be finished after midnight. */
const stale = () => day !== today() && (done() || !moves.length);
window.addEventListener("pageshow", (e) => {
	if (e.persisted && (!game || day === today() || stale())) load();
});
document.addEventListener("visibilitychange", () => {
	if (!document.hidden && game && stale()) load();
});
load();
