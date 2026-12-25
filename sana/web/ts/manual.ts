import { el, isAbort, within } from "./dom.ts";
import { mirrored, type Marked } from "./mirror.ts";
import { area, copy, keep, post, replace, status } from "./write.ts";

/** Mark is a part of the text that something else can be said for. */
interface Mark {
	start: number;
	end: number;
	synonyms: boolean;
	idioms: boolean;
}

interface Hit {
	start: number;
	end: number;
	word: string;
}

const WORD = /\p{Alphabetic}(?:[\p{Alphabetic}-]*\p{Alphabetic})?/gu;
const found = el("found");
let marks: Mark[] = [];
let current: Hit | undefined;
let markTimer: ReturnType<typeof setTimeout>;
let pickTimer: ReturnType<typeof setTimeout>;
let markRequest: AbortController | undefined;
let wordRequest: AbortController | undefined;

function draw(): void {
	const all: Marked[] = marks.map((m) => ({ start: m.start, end: m.end, kind: m.synonyms ? "synonyms" : m.idioms ? "idiom" : "none" }));
	if (current && !marks.some((m) => m.start === current!.start)) all.push({ start: current.start, end: current.end, kind: "none" });
	all.sort((a, b) => a.start - b.start);
	mirrored(area.value, all, (m) => current?.start === m.start);
}

function say(message: string): void {
	found.dataset.empty = message;
	found.replaceChildren();
}

async function suggest(text: string): Promise<void> {
	markRequest = new AbortController();
	try {
		marks = await post<Mark[]>("/api/marks", { text, seed: 0 }, markRequest.signal);
		status.textContent = marks.length ? "" : "Ei ehdotuksia.";
		draw();
	} catch (error) {
		if (isAbort(error)) return;
		status.textContent = "Ehdotuksia ei saatu.";
		console.error("Could not check the text.", error);
	}
}

function check(): void {
	clearTimeout(markTimer);
	markRequest?.abort();
	const text = area.value;
	if (text.trim()) markTimer = setTimeout(suggest, 400, text);
	else status.textContent = "";
}

/** wordAt finds the word at a place in a text. */
function wordAt(text: string, at: number): Hit | undefined {
	const m = [...text.matchAll(WORD)].findLast((m) => m.index <= at && at <= m.index + m[0].length);
	return m && { start: m.index, end: m.index + m[0].length, word: m[0] };
}

function sentenceOf(text: string, { start, end }: Hit): string {
	const from = Math.max(...[".", "!", "?", "\n"].map((c) => (start ? text.lastIndexOf(c, start - 1) : -1))) + 1;
	const rest = text.slice(end).search(/[.!?\n]/);
	return text.slice(from, rest < 0 ? undefined : end + rest);
}

/** pick shows what else can be said for the word where the caret is. */
async function pick(): Promise<void> {
	const at = area.selectionStart;
	if (document.activeElement !== area || at !== area.selectionEnd) return;
	const hit = wordAt(area.value, at);
	if (hit && hit.start === current?.start && hit.word === current.word) return;
	wordRequest?.abort();
	if (!hit) return;
	current = hit;
	draw();
	wordRequest = new AbortController();
	try {
		const body = await post<string>("/api/alternatives", { sentence: sentenceOf(area.value, hit), word: hit.word }, wordRequest.signal);
		if (current === hit) found.innerHTML = body;
	} catch (error) {
		if (isAbort(error)) return;
		if (current === hit) {
			current = undefined;
			draw();
			say("Ehdotuksia ei saatu.");
		}
		console.error("Could not load suggestions.", error);
	}
}

function later(event: Event): void {
	clearTimeout(pickTimer);
	pickTimer = setTimeout(pick, event.type === "click" ? 0 : 300);
}

area.oninput = (event) => {
	keep();
	marks = [];
	current = undefined;
	wordRequest?.abort();
	if (!area.value.trim()) say("Valitse sana tekstistä.");
	draw();
	check();
	later(event);
};
area.onclick = later;
area.onkeyup = later;
found.onclick = (event) => {
	const form = within(event, "[data-form]")?.dataset.form;
	if (form && current) replace(current.start, current.end, form);
};
el("copy").onclick = () => copy(area.value);
draw();
check();
