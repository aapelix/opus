/** The search box at the top of each page, with its suggestions. */

import { $, isAbort, within } from "./dom.ts";

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const form = $<HTMLFormElement>(".search");
const field = $<HTMLInputElement>("#search");
const list = $("#suggest");
const panel = $(".panel", form);
const marker = $(".marker", form);
let active = -1;
let request: AbortController | undefined;
let pause: ReturnType<typeof setTimeout>;
/** PAUSE is how long a user stops for when the word is perhaps ready. */
const PAUSE = 200;
let atFirst = () => {};

const rows = () => [...list.children] as HTMLElement[];

function open(on: boolean): void {
	panel.classList.toggle("open", on);
	field.ariaExpanded = `${on}`;
}

function select(i: number): void {
	const [old, row] = [active, i].map((n) => rows()[n]);
	if (old) old.ariaSelected = "false";
	active = i;
	if (!row) {
		marker.classList.remove("on");
		field.removeAttribute("aria-activedescendant");
		return;
	}
	row.ariaSelected = "true";
	field.setAttribute("aria-activedescendant", row.id);
	const first = !marker.classList.contains("on");
	marker.classList.toggle("snap", first);
	marker.style.translate = `0 ${row.offsetTop}px`;
	marker.style.height = `${row.offsetHeight}px`;
	marker.classList.add("on");
	if (first) {
		void marker.offsetHeight;
		marker.classList.remove("snap");
	}
}

function show(): void {
	select(-1);
	open(list.childElementCount > 0);
}

/** offer puts rows under the box. */
export function offer(rows: Node[]): void {
	list.replaceChildren(...rows);
	show();
}

/** whenEmpty is told when a user comes to the box or empties it. */
export function whenEmpty(f: () => void): void {
	atFirst = f;
	// The box may have got the focus before.
	if (document.activeElement === field && !field.value.trim()) f();
}

async function suggest(q: string): Promise<void> {
	request = new AbortController();
	try {
		const res = await fetch(`/api/suggest?q=${encodeURIComponent(q.toLowerCase())}`, { signal: request.signal });
		if (!res.ok) return;
		list.innerHTML = await res.text();
		show();
	} catch (error) {
		if (!isAbort(error)) console.error("Could not load suggestions.", error);
	}
}

/** ahead gets the page that Enter would open, so that the browser has it by then. */
function ahead(q: string): void {
	const { signal } = (request ??= new AbortController());
	fetch(`${form.action}?${new URLSearchParams({ q })}`, { signal, priority: "low" }).catch(() => {});
}

/** stop drops what was asked for. */
function stop(): string {
	clearTimeout(pause);
	request?.abort();
	select(-1);
	return field.value.trim();
}

field.oninput = () => {
	const q = stop();
	if (!q) return atFirst();
	suggest(q);
	pause = setTimeout(ahead, PAUSE, field.value);
};
field.onfocus = () => {
	if (field.value.trim()) open(list.childElementCount > 0);
	else atFirst();
};
field.onblur = () => setTimeout(open, 150, false);
list.onpointerdown = (e) => e.preventDefault();
list.onpointerleave = () => select(-1);
list.onpointermove = (e) => {
	const i = rows().indexOf(within(e, "a")!);
	if (i >= 0 && i !== active) select(i);
};
field.onkeydown = (e) => {
	const n = list.childElementCount;
	const shown = panel.classList.contains("open");
	if (e.key === "Escape") {
		e.preventDefault();
		if (shown) return open(false);
		field.value = "";
		stop();
		offer([]);
	} else if (shown && e.key === "ArrowDown") {
		e.preventDefault();
		select((active + 1) % n);
	} else if (shown && e.key === "ArrowUp") {
		e.preventDefault();
		select((active <= 0 ? n : active) - 1);
	} else if (shown && e.key === "Enter" && active >= 0) {
		e.preventDefault();
		rows()[active].click();
	}
};
form.onsubmit = (e) => {
	if (field.value.trim()) return;
	e.preventDefault();
	field.focus();
	if (calm.matches) return;
	const shake = [0, -7, 6, -3, 1, 0].map((x) => ({ transform: `translateX(${x}px)` }));
	field.animate(shake, { duration: 360, easing: "ease-out" });
};
// The page can come back from the history with its suggestions open.
window.addEventListener("pageshow", (e) => e.persisted && open(false));
window.addEventListener("keydown", (e) => {
	if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
	if (within(e, "input, textarea, select, [contenteditable]")) return;
	e.preventDefault();
	field.focus();
	field.select();
});
