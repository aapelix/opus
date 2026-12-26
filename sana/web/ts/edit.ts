import type { Found } from "../../../engine/src/editor.ts";
import type { Edit, Kind } from "../../../engine/src/edit.ts";
import type { Mark, Said, Suggestions } from "../../../engine/src/thesaurus.ts";
import { button, el, look, make, onceShown, type Kid } from "./dom.ts";
import type { Ask, Told } from "./editor.ts";
import { mirrored, type Marked } from "./mirror.ts";
import { area, copy, keep, replace, status } from "./write.ts";

const KINDS: Record<Kind, string> = {
	doubt: "Epävarmempi",
	sure: "Varmempi",
	potential: "Potentiaali",
	question: "Kysymys",
	present: "Preesens",
	past: "Imperfekti",
	conditional: "Konditionaali",
};
const aside = el("found");
const EMPTY = aside.dataset.empty!;
let marks: Mark[] = [];
/** found is missing when the text has changed since. */
let found: Found | undefined;
let timer: ReturnType<typeof setTimeout>;
let editor: Worker | undefined;
let ready = false;
let asked: Ask | undefined;
let told: Ask | undefined;

function draw(): void {
	const word = found?.word;
	const all: Marked[] = marks.map((m) => ({ start: m.start, end: m.end, kind: m.synonyms ? "synonyms" : "idiom" }));
	if (word && !marks.some((m) => m.start === word.start)) all.push({ start: word.start, end: word.end, kind: "none" });
	all.sort((a, b) => a.start - b.start);
	mirrored(area.value, all, (m) => word?.start === m.start);
}

/** changed gives the part of a sentence that is not as it was, in whole words. */
function changed(was: string, now: string): string {
	const [old, all] = [was, now].map((s) => s.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu) ?? []);
	const most = Math.min(old.length, all.length);
	let from = 0;
	while (from < most && old[from] === all[from]) from++;
	let same = 0;
	while (same < most - from && old.at(-1 - same) === all.at(-1 - same)) same++;
	const part = all.slice(from, all.length - same).join("");
	// If a word is only gone, those around it tell where from.
	return part.trim() || all.slice(Math.max(0, from - 2), all.length - same + 1).join("").trim();
}

/** swap is a button that puts something in the text, unless the text has changed since. */
function swap(f: Found, { start, end }: { start: number; end: number }, s: string, shown: string, title: string): HTMLButtonElement {
	const use = () => {
		if (found !== f) return;
		replace(start, end, s);
		ask();
	};
	return button(shown, use, { title });
}

const swaps = (all: HTMLButtonElement[]) => make("ul", { className: "swaps" }, ...all.map((b) => make("li", {}, b)));

function sentence(f: Found): Kid[] {
	const { start, end, edits } = f.sentence;
	const was = area.value.slice(start, end);
	const one = ({ kind, texts }: Edit) => [
		make("h3", { className: "kind" }, KINDS[kind]),
		swaps(texts.map((s) => swap(f, f.sentence, s, changed(was, s), s))),
	];
	return edits.length ? [make("h2", {}, "Lause"), ...edits.flatMap(one)] : [];
}

const sayings = (title: string, all: Said[]): Kid[] =>
	all.length ? [make("h3", {}, title), make("ul", {}, ...all.map((s) => make("li", {}, make("b", {}, s.phrase), " ", make("small", {}, s.gloss))))] : [];

function word(f: Found): Kid[] {
	if (!f.word) return [];
	const { start, end, readings, meant, sayings: others } = f.word;
	const one = ({ lemma, def, synonyms }: Suggestions["readings"][number]): Kid[] => {
		const link = Object.assign(look(lemma), { target: "_blank" });
		const all = synonyms.flatMap(({ lemma, forms, register }) =>
			forms.map((form) => {
				const b = swap(f, f.word!, form, form, lemma);
				if (register.length) b.append(" ", make("small", {}, register.join(", ")));
				return b;
			}),
		);
		return [make("p", {}, link, def && ` – ${def}`), all.length ? swaps(all) : undefined];
	};
	const kids = [...readings.flatMap(one), ...sayings("Sama sanontana", meant), ...sayings("Sanontoja tästä sanasta", others)];
	return kids.length ? [make("h2", {}, area.value.slice(start, end)), ...kids] : [];
}

function show(): void {
	draw();
	const kids = found ? [...sentence(found), ...word(found)] : [];
	aside.dataset.empty = found ? "Ei ehdotuksia." : EMPTY;
	aside.replaceChildren(...kids.filter((k) => k !== undefined));
}

/** start gets the editor and the dictionary, once there is a need for them. */
function start(): Worker {
	if (editor) return editor;
	const { worker, files, size } = area.dataset;
	editor = new Worker(worker!);
	editor.onmessage = ({ data }: MessageEvent<Told>) => {
		if ("ask" in data) answered(data);
		else if ("loaded" in data) loading(` ${data.loaded} %`);
		else failed();
	};
	editor.onerror = failed;
	editor.postMessage({ files: files!.split(" "), size: +size! });
	return editor;
}

function loading(percent = ""): void {
	if (area.value.trim()) status.textContent = `Ladataan sanakirjaa…${percent}`;
}

function failed(): void {
	editor?.terminate();
	editor = asked = undefined;
	ready = false;
	status.textContent = "Ehdotuksia ei saatu. Päivitä sivu tai yritä hetken päästä uudestaan.";
}

function answered(data: Extract<Told, { ask: Ask }>): void {
	if (!ready) status.textContent = "";
	ready = true;
	asked = undefined;
	if (data.ask.text !== area.value) return ask();
	({ ask: told, marks, found } = data);
	show();
	ask();
}

/** ask has the text looked at, unless nothing has changed or the editor is not done with the one before it. */
function ask(): void {
	clearTimeout(timer);
	const text = area.value;
	const isPlace = document.activeElement === area && area.selectionStart === area.selectionEnd;
	const at = isPlace ? area.selectionStart : told?.text === text ? told.at : undefined;
	if (asked || !text.trim() || (told?.text === text && told.at === at)) return;
	const worker = start();
	if (!ready) loading();
	worker.postMessage((asked = { text, at }));
}

function later(wait: number): void {
	clearTimeout(timer);
	timer = setTimeout(ask, wait);
}

area.addEventListener("input", () => {
	keep();
	marks = [];
	found = told = undefined;
	if (area.value.trim()) draw();
	else show();
	later(300);
});
area.onfocus = start;
area.onclick = () => later(0);
area.onkeyup = () => later(300);
// A click on a button leaves the focus in the text.
aside.onmousedown = (event) => {
	if ((event.target as Element).closest("button")) event.preventDefault();
};
el("copy").onclick = () => copy(area.value);
draw();
onceShown(ask);
