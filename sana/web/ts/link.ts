/** Links to one meaning or one form: buttons that give them, and what a link that was followed points to. */

import { $, $$, button, isAbort, make, within } from "./dom.ts";

const LINK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"></path></svg>';
const word = $(".word");
const told = make("p", { className: "told", role: "status" });
word.after(told);
let quiet: ReturnType<typeof setTimeout>;

function tell(text: string): void {
	clearTimeout(quiet);
	told.textContent = text;
	quiet = setTimeout(() => (told.textContent = ""), 2500);
}

async function give(name: string, value: string): Promise<void> {
	const url = new URL(location.pathname, location.origin);
	url.searchParams.set(name, value);
	try {
		if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ url: url.href });
		await navigator.clipboard.writeText(url.href);
		tell("Linkki kopioitu.");
	} catch (error) {
		if (!isAbort(error)) tell("Linkin kopiointi ei onnistunut.");
	}
}

const giver = (name: string, value: string, label: string) => button("", () => give(name, value), { className: "link", title: label, ariaLabel: label, innerHTML: LINK });

const isUnselected = () => getSelection()!.isCollapsed;

const meanings = $$("li[id^=m-]", word);
if (meanings.length > 1) {
	for (const li of meanings) {
		const p = $("p", li);
		const b = giver("merkitys", li.id.slice(2), "Linkki tähän merkitykseen");
		p.append(" ", b);
		// The button shows when it has focus: a touch screen has no hover.
		p.onclick = () => isUnselected() && b.focus({ preventScroll: true });
	}
}

for (const table of $$(".infl table", word)) {
	table.onclick = (e) => {
		const form = within(e, "td")?.textContent;
		// A click that ends a selection only selects.
		if (form && isUnselected()) give("muoto", form);
	};
}
for (const tabs of $$(".tabs:has(td)", word)) tabs.after(make("p", { className: "note" }, "Muotoa painamalla saat linkin siihen."));

/** follow lights the asked form in the tables, and shows the tabs it is on. */
function follow(form: string): Element | undefined {
	const same = (s: string | null) => s?.toLowerCase() === form.toLowerCase();
	const cells = $$(".infl td", word).filter((td) => same(td.textContent));
	for (const td of cells) td.classList.add("linked");
	for (const group of new Set(cells.map((td) => td.closest(".tabs")!))) {
		const on = cells.map((td) => td.closest<HTMLElement>("[role=tabpanel]")!).filter((panel) => group.contains(panel));
		if (on.every((panel) => panel.hidden)) $(`[aria-controls="${on[0].id}"]`, group).click();
	}
	const note = $("header + section > h2", word);
	if (!same(note.textContent)) return cells[0];
	note.append(" ", giver("muoto", form, "Linkki tähän muotoon"));
}

const asked = new URLSearchParams(location.search).get("muoto");
const target = word.querySelector("li.linked") ?? (asked && follow(asked));
const [came] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
// Going back keeps the place where one was.
if (target && came?.type === "navigate") target.scrollIntoView({ block: target.localName === "td" ? "center" : "start" });
