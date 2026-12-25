/** Arpoja: words or a sentence that the engine draws at random. What is asked for is in the address too. */

import { el, look, make } from "./dom.ts";

interface Word {
	word: string;
	def?: string;
	/** page is false of a name, which has none. */
	page: boolean;
}

interface Part {
	text: string;
	lemma?: string;
}

const form = el<HTMLFormElement>("pick");
const [out, status] = [el("out"), el("status")];
/** old has the sentences before the last one, on the page that draws them. */
const old = document.getElementById("old");
const OLD = 20;
let turns = 0;
/** next is drawn ahead, so that it shows at once when it is asked for. */
let next: { q: string; drawn: Promise<(Word & Part)[]> } | undefined;

const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;

const row = ({ word, def, page }: Word) => make("li", {}, page ? look(word) : word, def ? make("p", {}, def) : undefined);

const part = ({ text, lemma }: Part) => (lemma ? look(lemma, text) : text);

function putWords(got: Word[]): void {
	out.replaceChildren(...got.map(row));
	el("aloud").textContent = got.map((w) => w.word).join(", ");
}

/** putSentence shows a sentence. The one before it goes to the older ones. */
function putSentence(old: HTMLElement, got: Part[]): void {
	if (out.hasChildNodes()) {
		old.prepend(make("li", {}, ...out.childNodes));
		if (old.children.length > OLD) old.lastChild!.remove();
		el("before").hidden = false;
	}
	out.replaceChildren(...got.map(part));
}

/** asked gives the settings that are not as they were at first. */
function asked(): URLSearchParams {
	const q = new URLSearchParams();
	for (const [k, v] of new FormData(form)) if (v !== (field(k)!.querySelector<HTMLOptionElement>("[selected]")?.value ?? "")) q.append(k, `${v}`);
	return q;
}

async function get(q: string): Promise<(Word & Part)[]> {
	const seed = Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
	const res = await fetch(`${form.dataset.from}?${q}&siemen=${seed}`);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json();
}

async function draw(): Promise<void> {
	const turn = ++turns;
	const q = `${asked()}`;
	history.replaceState(null, "", q ? `?${q}` : location.pathname);
	status.textContent = "";
	const drawn = next?.q === q ? next.drawn : get(q);
	next = undefined;
	try {
		const got = await drawn;
		if (turn !== turns) return;
		if (old) putSentence(old, got);
		else putWords(got);
		next = { q, drawn: get(q) };
		// If this fails, the user is told when they want it.
		next.drawn.catch(() => {});
	} catch (error) {
		if (turn !== turns) return;
		status.textContent = "Arvonta ei onnistunut. Yritä uudestaan.";
		console.error("Could not draw.", error);
	}
}

el("copy").onclick = async () => {
	const words = [...out.querySelectorAll("li")].map((li) => li.firstChild!.textContent);
	try {
		await navigator.clipboard.writeText(old ? out.textContent! : words.join("\n"));
		status.textContent = "Kopioitu.";
	} catch {
		status.textContent = "Kopiointi ei onnistunut.";
	}
};
form.onsubmit = (e) => {
	e.preventDefault();
	draw();
};
form.onchange = draw;
for (const [k, v] of new URLSearchParams(location.search)) {
	const input = field(k);
	if (input instanceof HTMLInputElement) input.checked = v === input.value;
	else if (input instanceof HTMLSelectElement && [...input.options].some((o) => o.value === v)) input.value = v;
}
draw();
