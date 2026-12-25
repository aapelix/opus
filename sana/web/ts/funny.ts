import { $$, el, isAbort, make, recall, store } from "./dom.ts";
import { area, copy, keep, post, status } from "./write.ts";

/** Piece is a part of the text, and what may be said for it. */
interface Piece {
	text: string;
	options: string[];
	/** at is the option on show; after the last comes the text itself. */
	at: number;
}

const out = el("out");
const knobs = $$<HTMLInputElement>("#style input");
const SEEN = "sana-seen";
const STYLE = "sana-style";
let pieces: Piece[] = [];
let nodes: (Text | HTMLElement)[] = [];
let seen = recall<number[]>(SEEN) ?? [];
let timer: ReturnType<typeof setTimeout>;
let request: AbortController | undefined;

const kept = recall<Record<string, string>>(STYLE) ?? {};
for (const k of knobs) k.value = `${kept[k.name] ?? 0}`;
el<HTMLDetailsElement>("style").open = knobs.some((k) => k.value !== "0");

const style = () => Object.fromEntries(knobs.map((k) => [k.name, k.valueAsNumber]));

const shown = (p: Piece) => p.options[p.at] ?? p.text;

/** compose gives the text of each piece, with spaces and capitals mended around those that say nothing. */
function compose(ps: Piece[]): string[] {
	const words = ps.map(shown);
	const at = (i: number) => words[i] ?? "";
	const following = (i: number) => {
		let j = i + 1;
		while (j < words.length && !at(j)) j++;
		return j;
	};
	let trail = "";
	ps.forEach((p, i) => {
		if (at(i) || !p.options.length) {
			trail = (trail + at(i)).slice(-40);
			return;
		}
		let next = following(i);
		if (next >= words.length) return;
		if (!trail || /\s$/.test(trail)) {
			words[next] = at(next).trimStart();
			if (!at(next)) next = following(next);
		}
		if (next < words.length && (!trail.trim() || /[.!?…]["”)]?\s*$/.test(trail))) {
			words[next] = at(next).charAt(0).toUpperCase() + at(next).slice(1);
		}
	});
	return words;
}

function refresh(): void {
	compose(pieces).forEach((word, i) => {
		const [p, node] = [pieces[i], nodes[i]];
		node.textContent = p.options.length ? word || "＋" : word;
		if (node instanceof HTMLElement) node.toggleAttribute("data-original", p.at === p.options.length);
	});
}

function draw(): void {
	nodes = pieces.map((p) => {
		if (!p.options.length) return document.createTextNode("");
		const next = () => {
			p.at = (p.at + 1) % (p.options.length + 1);
			refresh();
		};
		const onkeydown = (e: KeyboardEvent) => {
			if (e.key !== "Enter" && e.key !== " ") return;
			e.preventDefault();
			next();
		};
		return make("span", { role: "button", tabIndex: 0, title: p.text ? `Ilman vaihtoa: ${p.text}` : "Lisäys", onclick: next, onkeydown });
	});
	refresh();
	out.replaceChildren(...nodes);
}

function remember(told: number[]): void {
	seen = [...new Set([...told, ...seen])].slice(0, 300);
	store(SEEN, seen);
}

async function rewrite(text: string): Promise<void> {
	request = new AbortController();
	try {
		const body = { text, seed: Math.floor(Math.random() * 2 ** 32), seen, ...style() };
		const told = await post<{ pieces: Piece[]; told?: number[] }>("/api/funny", body, request.signal);
		pieces = told.pieces;
		status.textContent = pieces.some((p) => p.options.length) ? "" : "Tästä ei keksitty mitään.";
		remember(told.told ?? []);
		draw();
	} catch (error) {
		if (isAbort(error)) return;
		status.textContent = "Muunnos ei onnistunut.";
		console.error("Could not rewrite the text.", error);
	}
}

function change(wait: number): void {
	clearTimeout(timer);
	request?.abort();
	const text = area.value;
	if (text.trim()) {
		timer = setTimeout(rewrite, wait, text);
		return;
	}
	pieces = [];
	status.textContent = "";
	draw();
}

area.oninput = () => {
	keep();
	change(300);
};
el("style").oninput = () => {
	store(STYLE, style());
	change(150);
};
el("again").onclick = () => change(0);
el("copy").onclick = () => copy(compose(pieces).join(""));
change(0);
