// Arpoja: words or a sentence that the engine draws at random. What is asked
// for is in the address too.
const el = (id) => document.getElementById(id);
const [form, out, old, status] = ["pick", "out", "old", "status"].map(el);
const OLD = 20;
let request;

function link(word, text = word) {
	const a = document.createElement("a");
	a.href = `/w/${encodeURIComponent(word)}`;
	a.textContent = text;
	return a;
}

function row({ word, def, page }) {
	const li = document.createElement("li");
	li.append(page ? link(word) : word);
	if (def) {
		const p = document.createElement("p");
		p.textContent = def;
		li.append(p);
	}
	return li;
}

const part = ({ text, lemma }) => (lemma ? link(lemma, text) : text);

// put shows what was drawn. The sentence before it goes to the older ones.
function put(got) {
	if (!old) {
		out.replaceChildren(...got.map(row));
		el("aloud").textContent = got.map((w) => w.word).join(", ");
		return;
	}
	if (out.hasChildNodes()) {
		const li = document.createElement("li");
		li.append(...out.childNodes);
		old.prepend(li);
		if (old.children.length > OLD) old.lastChild.remove();
		el("before").hidden = false;
	}
	out.replaceChildren(...got.map(part));
}

// asked gives the settings that are not as they were at first.
function asked() {
	const q = new URLSearchParams(new FormData(form));
	const first = (k) => form.elements[k].querySelector("[selected]")?.value ?? "";
	for (const [k, v] of [...q]) if (v === first(k)) q.delete(k);
	return q;
}

async function draw() {
	request?.abort();
	request = new AbortController();
	const q = asked();
	history.replaceState(null, "", q.size ? `?${q}` : location.pathname);
	q.set("siemen", Math.floor(Math.random() * Number.MAX_SAFE_INTEGER));
	status.textContent = "";
	try {
		const res = await fetch(`${form.dataset.from}?${q}`, { signal: request.signal });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		put(await res.json());
	} catch (error) {
		if (error.name === "AbortError") return;
		status.textContent = "Arvonta ei onnistunut. Yritä uudestaan.";
		console.error("Could not draw.", error);
	}
}

el("copy").onclick = async () => {
	const words = [...out.querySelectorAll("li")].map((li) => li.firstChild.textContent);
	try {
		await navigator.clipboard.writeText(old ? out.textContent : words.join("\n"));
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
	const input = form.elements[k];
	if (input?.type === "checkbox") input.checked = v === input.value;
	else if (input && [...input.options].some((o) => o.value === v)) input.value = v;
}
draw();
