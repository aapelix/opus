/** The copy of the text that lies under it and draws its marks. */

import { el, make } from "./dom.ts";

export interface Marked {
	start: number;
	end: number;
	kind: string;
}

const mirror = el("mirror");

/** mirrored marks parts of a text, given in order. One that starts within another is left out. */
export function mirrored(text: string, marks: Marked[], isCurrent: (m: Marked) => boolean): void {
	const out: (string | Node)[] = [];
	let upTo = 0;
	for (const m of marks) {
		if (m.start < upTo) continue;
		const mark = make("mark", {}, text.slice(m.start, m.end));
		mark.dataset.kind = m.kind;
		mark.toggleAttribute("data-current", isCurrent(m));
		out.push(text.slice(upTo, m.start), mark);
		upTo = m.end;
	}
	mirror.replaceChildren(...out, `${text.slice(upTo)}\n`);
}
