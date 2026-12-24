// Links to one meaning or one form: buttons that give them, and what a link
// that was followed points to.
const LINK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"></path></svg>';
const asked = new URLSearchParams(location.search);
const told = document.createElement("p");
told.className = "told";
told.setAttribute("role", "status");
word.after(told);
let quiet;

function tell(text) {
	clearTimeout(quiet);
	told.textContent = text;
	quiet = setTimeout(() => (told.textContent = ""), 2500);
}

async function give(name, value) {
	const url = new URL(location.pathname, location.origin);
	url.searchParams.set(name, value);
	try {
		if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ url: url.href });
		await navigator.clipboard.writeText(url.href);
		tell("Linkki kopioitu.");
	} catch (error) {
		if (error.name !== "AbortError") tell("Linkin kopiointi ei onnistunut.");
	}
}

function button(name, value, label) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "link";
	b.title = label;
	b.setAttribute("aria-label", label);
	b.innerHTML = LINK;
	b.onclick = () => give(name, value);
	return b;
}

const meanings = [...word.querySelectorAll("li[id^=m-]")];
if (meanings.length > 1) {
	for (const li of meanings) {
		const p = li.querySelector("p");
		const b = button("merkitys", li.id.slice(2), "Linkki tähän merkitykseen");
		p.append(" ", b);
		// The button shows when it has focus: a touch screen has no hover.
		p.onclick = () => getSelection().isCollapsed && b.focus({ preventScroll: true });
	}
}

for (const table of word.querySelectorAll(".infl table")) {
	table.onclick = (e) => {
		const form = e.target.closest("td")?.textContent;
		// A click that ends a selection only selects.
		if (form && getSelection().isCollapsed) give("muoto", form);
	};
}
for (const tabs of word.querySelectorAll(".tabs:has(td)")) {
	const p = document.createElement("p");
	p.className = "note";
	p.textContent = "Muotoa painamalla saat linkin siihen.";
	tabs.after(p);
}

// follow lights the asked form in the tables, and shows the tabs it is on.
function follow(form) {
	const same = (s) => s?.toLowerCase() === form.toLowerCase();
	const cells = [...word.querySelectorAll(".infl td")].filter((td) => same(td.textContent));
	for (const td of cells) td.classList.add("linked");
	for (const group of new Set(cells.map((td) => td.closest(".tabs")))) {
		const on = cells.map((td) => td.closest("[role=tabpanel]")).filter((panel) => group.contains(panel));
		if (on.every((panel) => panel.hidden)) group.querySelector(`[aria-controls="${on[0].id}"]`).click();
	}
	const note = word.querySelector("header + section > h2");
	if (!same(note.textContent)) return cells[0];
	note.append(" ", button("muoto", form, "Linkki tähän muotoon"));
}

const target = word.querySelector("li.linked") ?? (asked.get("muoto") && follow(asked.get("muoto")));
// Going back keeps the place where one was.
if (target && performance.getEntriesByType("navigation")[0]?.type === "navigate") target.scrollIntoView({ block: target.localName === "td" ? "center" : "start" });
