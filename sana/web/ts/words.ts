/**
 * Sanat: the words of today's Finnish, filtered in the browser. The words come
 * in one static file for each first letter, fetched only when needed.
 */

import { $, $$, el, look, make } from "./dom.ts";

type Word = [word: string, syllables: number, classes: number];
type Query = Record<string, string>;

const files = new Map<string, string>(JSON.parse($(".explore").dataset.files!));
const form = el<HTMLFormElement>("filters");
const count = el("count");
const results = el("results");
const more = el("more");
const PAGE = 300;
const loaded = new Map<string, Promise<Word[]>>();
const order = new Intl.Collator("fi");
let shown: Word[] = [];
let upTo = 0;
let run = 0;
let timer: ReturnType<typeof setTimeout>;

async function fetched(path: string): Promise<Word[]> {
	const res = await fetch(path);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const lines = (await res.text()).split("\n").filter(Boolean);
	return lines.map((line) => {
		const [w, s, p] = line.split("\t");
		return [w, +s, +p];
	});
}

/** load gives the words of a letter. */
function load(letter: string): Promise<Word[]> {
	let got = loaded.get(letter);
	if (!got) {
		got = fetched(files.get(letter)!);
		got.catch(() => loaded.delete(letter));
		loaded.set(letter, got);
	}
	return got;
}

function settings(): Query {
	const all = Array.from(new FormData(form), ([k, v]) => [k, `${v}`.trim().toLowerCase()]);
	return Object.fromEntries(all.filter(([, v]) => v));
}

/**
 * matcher turns a pattern into a regular expression: ? is one letter and *
 * anything. A pattern without them matches the start of a word.
 */
function matcher(p?: string): RegExp | undefined {
	if (!p) return;
	const body = [...p].map((c) => (c === "?" ? "." : c === "*" ? ".*" : c.replace(/[.+^${}()|[\]\\]/g, "\\$&"))).join("");
	return new RegExp(`^${body}${/[?*]/.test(p) ? "$" : ""}`, "u");
}

function harmony(w: string): string {
	const [back, front] = [/[aou]/.test(w), /[äöy]/.test(w)];
	return back && front ? "molemmat" : back ? "taka" : front ? "etu" : "ei";
}

const backwards = (w: string) => [...w].reverse().join("");

function keep(q: Query): (w: Word) => boolean {
	const re = matcher(q.kuvio);
	const least = +q.vahintaan || 0;
	const most = +q.enintaan || Infinity;
	const syllables = +q.tavuja || 0;
	return ([w, s, p]) =>
		(!re || re.test(w)) &&
		w.length >= least &&
		w.length <= most &&
		(!syllables || s === syllables) &&
		(!q.luokka || (q.luokka === "muu" ? !(p & 15) : (p & +q.luokka) > 0)) &&
		(!q.sointu || harmony(w) === q.sointu) &&
		(!q.palindromi || (w.length > 1 && w === backwards(w)));
}

function sort(ws: Word[], by?: string): Word[] {
	if (by === "takaperin") {
		const back = new Map(ws.map(([w]) => [w, backwards(w)]));
		return ws.sort((a, b) => order.compare(back.get(a[0])!, back.get(b[0])!));
	}
	if (by === "pisin") return ws.sort((a, b) => b[0].length - a[0].length);
	if (by === "lyhyin") return ws.sort((a, b) => a[0].length - b[0].length);
	return ws;
}

/** letters gives the files a search needs: the pattern's first letter, or all. */
function letters(q: Query): string[] {
	const first = q.kuvio?.[0];
	if (first && files.has(first)) return [first];
	if (first && !/[?*]/.test(first)) return [];
	return [...files.keys()];
}

function draw(): void {
	const next = shown.slice(upTo, upTo + PAGE).map(([w]) => make("li", {}, look(w)));
	results.append(...next);
	upTo += next.length;
	more.hidden = upTo >= shown.length;
}

async function update(): Promise<void> {
	const q = settings();
	const url = `${new URLSearchParams(q)}`;
	history.replaceState(null, "", url ? `?${url}` : location.pathname);
	const mine = ++run;
	results.replaceChildren();
	more.hidden = true;
	shown = [];
	upTo = 0;
	if (!url) {
		count.textContent = "Valitse kirjain tai kirjoita kuvio.";
		return;
	}
	const need = letters(q);
	if (need.some((l) => !loaded.has(l))) count.textContent = "Ladataan sanoja…";
	let lists: Word[][];
	try {
		lists = await Promise.all(need.map(load));
	} catch {
		if (mine === run) count.textContent = "Sanoja ei saatu ladattua. Yritä uudestaan.";
		return;
	}
	if (mine !== run) return;
	shown = sort(lists.flat().filter(keep(q)), q.jarj);
	count.textContent = `${shown.length.toLocaleString("fi-FI")} ${shown.length === 1 ? "sana" : "sanaa"}`;
	draw();
}

/** show fills the form from a query string and searches with it. */
function show(search: string): void {
	const q = new URLSearchParams(search);
	for (const input of form.elements as Iterable<Element>) {
		if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement) || !input.name) continue;
		const value = q.get(input.name);
		if (input instanceof HTMLInputElement && input.type === "checkbox") input.checked = value === input.value;
		else input.value = value ?? "";
	}
	update();
}

form.addEventListener("input", () => {
	clearTimeout(timer);
	timer = setTimeout(update, 150);
});
form.addEventListener("submit", (e) => {
	e.preventDefault();
	update();
});
more.onclick = draw;
for (const b of $$("[data-q]")) b.onclick = () => show(b.dataset.q!);
show(location.search);
