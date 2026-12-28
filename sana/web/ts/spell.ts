import type { Issue, Kind } from "../../../engine/src/spell.ts";
import { button, el, make, recall, store, type Kid } from "./dom.ts";
import { mirrored } from "./mirror.ts";
import type { Told } from "./speller.ts";
import { area, copy, keep, replace, status } from "./write.ts";

const found = el("found");
const IGNORE = "sana-ohita";
const KINDS: Record<Kind, string> = {
	typo: "Ei sanakirjassa",
	case: "Nimi kirjoitetaan isolla",
	repeat: "Sama sana kahdesti",
	start: "Virke alkaa isolla kirjaimella",
	end: "Lopusta puuttuu piste",
	question: "Kysymys päättyy kysymysmerkkiin",
	small: "Kirjoitetaan pienellä",
	comma: "Pilkku puuttuu",
	pause: "Pilkku on turha",
	space: "Väli puuttuu tai on liikaa",
	mark: "Välimerkki on turha",
	pair: "Toinen sulje tai lainausmerkki puuttuu",
	dash: "Tähän kuuluu ajatusviiva",
	time: "Kellonajassa on piste",
	short: "Lyhenne kirjoitetaan toisin",
	person: "Verbi on väärässä persoonassa",
	negation: "Kieltosanan jälkeen verbi on toisessa muodossa",
	ending: "Lukusanan jälkeen sana on partitiivissa",
	owner: "Omistusliite puuttuu",
	words: "Kirjoitetaan toisin",
};
/** OF_WORD are the kinds that are wrong with a word wherever it is, so that it is ignored everywhere. */
const OF_WORD: Kind[] = ["typo", "case", "repeat"];
/** BETWEEN are the kinds that are shown with the words around them, as they are of little but a space or a mark. */
const BETWEEN: Kind[] = ["comma", "pause", "space", "mark", "pair"];
const ignored = new Set(recall<string[]>(IGNORE));
/** passed are the places ignored for now. */
const passed = new Set<string>();
let text = area.value;
let issues: Issue[] = [];
let checked = false;
let typing = false;
let current: Issue | undefined;
let timer: ReturnType<typeof setTimeout>;
let speller: Worker | undefined;
let ready = false;
let asked: string | undefined;

const partOf = (i: Issue) => text.slice(i.start, i.end).trim();
const wordOf = (i: Issue) => partOf(i).toLowerCase();

const placeOf = (i: Issue) => `${i.kind} ${text.slice(Math.max(0, i.start - 20), i.end)}`;

/** within writes s in the place of an issue, with the words it touches. */
function within(i: Issue, s: string): string {
	if (!BETWEEN.includes(i.kind)) return s;
	return text.slice(0, i.start).match(/\S*$/)![0] + s + text.slice(i.end).match(/^\S*/)![0];
}

const wrong = (i: Issue) => within(i, text.slice(i.start, i.end)).trim();

/** isDone is false of what may still change as the text is typed. */
function isDone(i: Issue): boolean {
	if (!typing || i.kind === "case" || i.kind === "repeat") return true;
	return i.kind !== "end" && !(area.selectionStart === area.selectionEnd && area.selectionStart === i.end);
}

/** isUnder is true if a is on the same text as b, and has to wait until that is fixed. */
function isUnder(a: Issue, b: Issue): boolean {
	const by = b.end - b.start - (a.end - a.start);
	return a !== b && a.start < b.end && b.start < a.end && (by < 0 || (!by && issues.indexOf(b) < issues.indexOf(a)));
}

/**
 * shift moves the issues past an edit so they stay on their words until the
 * text is checked again, and drops the ones the edit touched.
 */
function shift(next: string): void {
	const most = Math.min(text.length, next.length);
	let from = 0;
	while (from < most && text[from] === next[from]) from++;
	let same = 0;
	while (same < most - from && text[text.length - 1 - same] === next[next.length - 1 - same]) same++;
	const to = text.length - same;
	const by = next.length - text.length;
	issues = issues.filter((i) => i.end < from || i.start > to).map((i) => (i.start > to ? { ...i, start: i.start + by, end: i.end + by } : i));
	text = next;
}

/** shown are the issues to underline: not the ignored ones, and one at a time of those on the same words. */
function shown(): Issue[] {
	const list = issues.filter((i) => !(OF_WORD.includes(i.kind) ? ignored.has(wordOf(i)) : passed.has(placeOf(i))) && isDone(i));
	return list.filter((i) => !list.some((other) => isUnder(i, other)));
}

const fix = (i: Issue, s: string) => button(i.kind === "repeat" ? "Poista toinen" : within(i, s), () => replace(i.start, i.end, s));

/** detail tells about one issue and offers its fixes. */
function detail(i: Issue): Kid[] {
	const word = partOf(i);
	const fixes = i.fixes.length ? make("ul", { className: "fixes" }, ...i.fixes.map((s) => make("li", {}, fix(i, s)))) : make("p", {}, "Ei ehdotuksia.");
	const find = i.kind === "typo" ? make("a", { href: `/s?q=${encodeURIComponent(word)}` }, "Hae sanakirjasta") : undefined;
	const more = make("div", { className: "more" }, button("Ohita", () => ignore(i)), find);
	return [make("h2", {}, wrong(i)), make("p", { className: "kind" }, KINDS[i.kind]), fixes, more];
}

/** overview lists every issue, so one click takes to it. */
function overview(list: Issue[]): Kid[] {
	if (!list.length) return [];
	const rows = list.map((i) => {
		const b = button("", () => go(i));
		const to = i.kind === "repeat" ? "poista toinen" : i.fixes.length ? within(i, i.fixes[0]) : undefined;
		b.append(make("s", {}, wrong(i)), ...(to ? [make("span", {}, to)] : []));
		return make("li", {}, b);
	});
	return [make("h2", {}, "Korjattavaa"), make("ul", { className: "issues" }, ...rows)];
}

function go(i: Issue): void {
	area.focus();
	area.setSelectionRange(i.start, i.end);
	render();
}

function ignore(i: Issue): void {
	if (OF_WORD.includes(i.kind)) {
		ignored.add(wordOf(i));
		store(IGNORE, [...ignored]);
	} else passed.add(placeOf(i));
	area.focus();
	render();
}

function render(): void {
	const list = shown();
	const [at, end] = [area.selectionStart, area.selectionEnd];
	current = document.activeElement === area ? list.find((i) => i.start <= at && end <= i.end) : undefined;
	mirrored(text, list, (i) => i === current);
	found.replaceChildren(...(current ? detail(current) : overview(list)).filter((k) => k !== undefined));
	if (!checked) return;
	const n = list.length;
	status.textContent = !text.trim() ? "" : n ? `${n} ${n === 1 ? "kohta" : "kohtaa"} tarkistettavana.` : "Ei virheitä.";
}

/** start gets the speller and the dictionary, once there is a need for them. */
function start(): Worker {
	if (speller) return speller;
	const { worker, files, size } = area.dataset;
	speller = new Worker(worker!);
	speller.onmessage = ({ data }: MessageEvent<Told>) => {
		if ("issues" in data) answered(data.issues);
		else if ("loaded" in data) loading(data.loaded);
		else failed();
	};
	speller.onerror = failed;
	speller.postMessage({ files: files!.split(" "), size: +size! });
	return speller;
}

function loading(percent: number): void {
	if (text.trim()) status.textContent = `Ladataan sanakirjaa… ${percent} %`;
}

function failed(): void {
	speller?.terminate();
	speller = asked = undefined;
	ready = false;
	status.textContent = "Tarkistus ei onnistunut. Päivitä sivu tai yritä hetken päästä uudestaan.";
}

function answered(got: Issue[]): void {
	const same = asked === text;
	asked = undefined;
	ready = true;
	if (!same) return ask();
	issues = got;
	checked = true;
	render();
}

/** ask has the text checked, or waits for the speller to be done with the one before it. */
function ask(): void {
	if (asked !== undefined || !text.trim()) return;
	const worker = start();
	if (!ready) status.textContent = "Ladataan sanakirjaa…";
	asked = text;
	worker.postMessage(text);
}

function check(): void {
	clearTimeout(timer);
	checked = !text.trim();
	if (checked) issues = [];
	else timer = setTimeout(ask, 300);
}

area.addEventListener("input", (event) => {
	const { inputType } = event as InputEvent;
	keep();
	typing = !!inputType?.startsWith("insert") && inputType !== "insertFromPaste";
	shift(area.value);
	check();
	render();
});
area.onfocus = start;
area.onclick = () => {
	typing = false;
	render();
};
area.onkeyup = (event) => {
	if (/^(Arrow|Home|End|Page)/.test(event.key)) typing = false;
	render();
};
area.onblur = () => {
	typing = false;
	setTimeout(render, 200);
};
// A click on a button leaves the focus in the text.
found.onmousedown = (event) => {
	if ((event.target as Element).closest("button")) event.preventDefault();
};
el("copy").onclick = () => copy(area.value);
check();
render();
