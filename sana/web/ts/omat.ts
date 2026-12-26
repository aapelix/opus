import { button, el, look, make, within } from "./dom.ts";
import type { Kind } from "./mine.ts";

const lists: Record<Kind, HTMLElement> = { saved: el("saved"), history: el("history") };
const keepBox = el<HTMLInputElement>("keep");
const clearButton = el<HTMLButtonElement>("clear");

function row(kind: Kind, { word, at }: { word: string; at: number }): HTMLElement {
	const drop = button("×", (e) => remove(kind, word, within(e, "li")!), { className: "drop", ariaLabel: `Poista ${word}`, title: "Poista" });
	return make("li", {}, look(word), make("small", {}, mine.ago(at)), drop);
}

/** remove takes a word off its list. The focus goes to the next one, or the last. */
function remove(kind: Kind, word: string, li: Element): void {
	const ul = lists[kind];
	const at = [...ul.children].indexOf(li);
	mine.mark(kind, word, true);
	const rest = ul.querySelectorAll<HTMLElement>(".drop");
	(rest[Math.min(at, rest.length - 1)] ?? (ul.previousElementSibling as HTMLElement | null))?.focus();
}

function draw(): void {
	for (const kind of ["saved", "history"] as const) lists[kind].replaceChildren(...mine.words(kind).map((x) => row(kind, x)));
	const n = lists.saved.childElementCount;
	el("saved-count").textContent = `${n || ""}`;
	el("saved-count").hidden = !n;
	clearButton.disabled = !lists.history.childElementCount;
	keepBox.checked = mine.keepsHistory();
	el("local").hidden = mine.signedIn();
	el("synced").hidden = !mine.signedIn();
}

keepBox.onchange = () => mine.keepHistory(keepBox.checked);
clearButton.onclick = () => {
	if (confirm("Tyhjennetäänkö koko historia?")) mine.clearAll("history");
};
window.addEventListener("mine", draw);
draw();
