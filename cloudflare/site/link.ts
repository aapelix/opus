// Links to one meaning or one form of a word. The slots are those of its page:
// t title, d description, w word, p path, q query, m main.

export type Slots = Record<"t" | "d" | "w" | "p" | "q" | "m", string>;

// short cuts HTML text at a space, so it never cuts an entity.
function short(text: string) {
	return text.length > 140 ? `${text.slice(0, 141).replace(/[,;:]? \S*$/, "")}…` : text;
}

// toMeaning marks the meaning that has the code, and describes it.
export function toMeaning(slots: Slots, code: string | null): Slots {
	const id = `id="m-${code}"`;
	const at = /^[0-9a-f]{4}$/.test(code ?? "") ? slots.m.indexOf(id) : -1;
	if (at < 0) return slots;
	const [, text] = slots.m.slice(at).match(/itemprop="description">(.*?)<\/span>/)!;
	return { ...slots, d: `${slots.w}: ${short(text)}`, q: `?merkitys=${code}`, m: slots.m.replace(id, `${id} class="linked"`) };
}

// toForm adds the note that explains a form, and describes the form.
export function toForm(slots: Slots, form: string, note?: string): Slots {
	if (!note) return slots;
	const parts = (tag: RegExp) => [...note.split("</dl>")[0].matchAll(tag)].map((m) => m[1].replace(/<[^>]+>/g, ""));
	const [name] = parts(/<h2>(.*?)<\/h2>/g);
	const sum = parts(/<p class="sum">(.*?)<\/p>/g);
	return {
		...slots,
		t: `${name} – ${slots.w}`,
		d: short([...sum, parts(/<dd>(.*?)<\/dd>/g).join("; ")].join(" – ")),
		q: `?muoto=${encodeURIComponent(form)}`,
		m: slots.m.replace("</header>", () => `</header>${note}`)
	};
}
