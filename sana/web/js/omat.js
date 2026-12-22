const byId = (id) => document.getElementById(id);
const lists = { saved: byId("saved"), history: byId("history") };
const keepBox = byId("keep");
const clearButton = byId("clear");

function row(kind, x) {
	const li = document.createElement("li");
	const a = document.createElement("a");
	a.href = `/w/${encodeURIComponent(x.word)}`;
	a.textContent = x.word;
	const when = document.createElement("small");
	when.textContent = mine.ago(x.at);
	const drop = document.createElement("button");
	drop.type = "button";
	drop.className = "drop";
	drop.dataset.kind = kind;
	drop.dataset.word = x.word;
	drop.setAttribute("aria-label", `Poista ${x.word}`);
	drop.title = "Poista";
	drop.textContent = "×";
	li.append(a, when, drop);
	return li;
}

function draw() {
	for (const [kind, ul] of Object.entries(lists)) ul.replaceChildren(...mine.words(kind).map((x) => row(kind, x)));
	const n = lists.saved.childElementCount;
	byId("saved-count").textContent = n || "";
	byId("saved-count").hidden = !n;
	clearButton.disabled = !lists.history.childElementCount;
	keepBox.checked = mine.keepsHistory();
	byId("local").hidden = mine.signedIn();
	byId("synced").hidden = !mine.signedIn();
}

// After a word is removed the focus goes to the next one, or the last.
for (const ul of Object.values(lists)) {
	ul.onclick = (e) => {
		const b = e.target.closest(".drop");
		if (!b) return;
		const at = [...ul.children].indexOf(b.closest("li"));
		mine.mark(b.dataset.kind, b.dataset.word, true);
		const rest = ul.querySelectorAll(".drop");
		(rest[Math.min(at, rest.length - 1)] ?? ul.previousElementSibling)?.focus();
	};
}

keepBox.onchange = () => mine.keepHistory(keepBox.checked);
clearButton.onclick = () => {
	if (confirm("Tyhjennetäänkö koko historia?")) mine.clearAll("history");
};
addEventListener("mine", draw);
draw();
