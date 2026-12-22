const reading = el("reading");
const found = el("found");
const narrow = matchMedia("(max-width: 899px)");
let shown;
let current = -1;
let readTimer;
let readRequest;
const explained = new Map();
const EXPLAIN_MAX = +reading.dataset.explainMax;

function make(tag, text, attrs = {}) {
	const node = document.createElement(tag);
	if (text !== undefined) node.textContent = text;
	for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
	return node;
}

const wordHref = (w) => `/w/${encodeURIComponent(w)}`;

// draw lays the text out with every word a button.
function draw() {
	const { text, words, found: all } = shown;
	const out = [];
	let upTo = 0;
	words.forEach(([from, to, i], n) => {
		const f = all[i];
		const b = make("button", text.slice(from, to), { type: "button", class: "w", "data-n": n, tabindex: n === Math.max(current, 0) ? 0 : -1 });
		if (!f.readings.length && !f.parts?.length) b.dataset.unknown = "";
		if (n === current) b.setAttribute("aria-pressed", "true");
		out.push(text.slice(upTo, from), b);
		upTo = to;
	});
	out.push(text.slice(upTo));
	reading.replaceChildren(...out);
}

function entry(r) {
	const box = make("section", undefined, { class: "reading" });
	const head = make("h3");
	head.append(make("a", r.lemma, { href: wordHref(r.lemma) }));
	const star = make("button", undefined, { type: "button", class: "star", "data-save": r.lemma, "aria-pressed": "false", "aria-label": `Tallenna ${r.lemma}` });
	const icon = document.querySelector(".own svg");
	star.append(icon ? icon.cloneNode(true) : "★");
	head.append(star);
	box.append(head);
	if (r.pos) box.append(make("p", r.pos, { class: "pos" }));
	if (r.forms?.length) {
		const ul = make("ul", undefined, { class: "forms" });
		for (const f of r.forms) ul.append(make("li", f));
		box.append(ul);
	}
	if (r.def) box.append(make("p", r.def, { class: "def" }));
	return box;
}

// sentence is the sentence of the text that the word starting at at is in.
function sentence(at) {
	let from = 0;
	for (const m of shown.text.matchAll(/[.!?…]+[")\]»”’]*\s+|\n\s*/g)) {
		const to = m.index + m[0].length;
		if (to > at) return shown.text.slice(from, to).trim();
		from = to;
	}
	return shown.text.slice(from).trim();
}

// lay puts an explanation in box: its lines starting "- " as a list, the
// rest as paragraphs.
function lay(box, text, said) {
	const out = [make("blockquote", text)];
	let list;
	for (const raw of said.split("\n")) {
		const line = raw.replaceAll("**", "").trim();
		if (!line) list = undefined;
		else if (/^[-•*]\s+/.test(line)) {
			if (!list) out.push((list = make("ul")));
			list.append(make("li", line.replace(/^[-•*]\s+/, "")));
		} else {
			list = undefined;
			out.push(make("p", line));
		}
	}
	box.replaceChildren(...out);
}

// explain asks the AI to explain a sentence, once: Plus only.
async function explain(text, box, button) {
	if ([...text].length > EXPLAIN_MAX) {
		box.textContent = "Lause on liian pitkä selitettäväksi.";
		return;
	}
	button.disabled = true;
	box.textContent = "Selitetään…";
	try {
		const told = await (await post("/api/explain", { text })).json();
		counted(told);
		explained.set(text, told.text);
		lay(box, text, told.text);
		button.hidden = true;
	} catch (error) {
		const told = await error.res?.json().catch(() => ({}));
		if (!refused(told, box)) box.textContent = error.res?.status === 429 ? "Liian monta pyyntöä kerralla. Odota hetki." : "Selitys ei juuri nyt onnistunut.";
		console.error("Could not explain the sentence.", error);
	} finally {
		button.disabled = false;
	}
}

// explainer is the button that explains the sentence of a word, and where
// the explanation goes.
function explainer(at) {
	const text = sentence(at);
	const box = make("div", undefined, { class: "explain", "aria-live": "polite" });
	const button = make("button", "Selitä lause", { type: "button", class: "explain-go" });
	const chip = make("span", "Plus", { class: "chip" });
	chip.hidden = ai.plus;
	button.append(chip);
	button.onclick = () => explain(text, box, button);
	if (explained.has(text)) {
		lay(box, text, explained.get(text));
		button.hidden = true;
	}
	return [button, box];
}

// show tells about the nth word of the text.
function show(n) {
	current = n;
	for (const b of reading.querySelectorAll("[aria-pressed]")) b.removeAttribute("aria-pressed");
	const button = reading.querySelector(`[data-n="${n}"]`);
	button?.setAttribute("aria-pressed", "true");
	const [from, to, i] = shown.words[n];
	const f = shown.found[i];
	const close = make("button", "×", { type: "button", class: "close", "aria-label": "Sulje" });
	close.onclick = hide;
	const out = [close, make("h2", shown.text.slice(from, to)), ...explainer(from)];
	for (const r of f.readings) out.push(entry(r));
	if (!f.readings.length && f.parts?.length) {
		out.push(make("p", "Sanakirjassa ei ole tätä sanaa, mutta se näyttää yhdyssanalta:"));
		const ul = make("ul", undefined, { class: "parts" });
		for (const p of f.parts) {
			const li = make("li");
			li.append(make("a", p.lemma, { href: wordHref(p.lemma) }));
			if (p.def) li.append(make("small", p.def));
			ul.append(li);
		}
		out.push(ul);
	}
	if (!f.readings.length && !f.parts?.length) {
		const p = make("p", "Sanaa ei löytynyt sanakirjasta. ");
		p.append(make("a", "Hae samankaltaisia", { href: `/s?q=${encodeURIComponent(f.word)}` }));
		out.push(p);
	}
	found.replaceChildren(...out);
	mine.stars(found);
	if (narrow.matches) button?.scrollIntoView({ block: "nearest" });
}

// hide closes the word, as on a phone it covers part of the text.
function hide() {
	const button = reading.querySelector("[aria-pressed]");
	button?.removeAttribute("aria-pressed");
	current = -1;
	found.replaceChildren();
	button?.focus();
}

function readText() {
	clearTimeout(readTimer);
	readRequest?.abort();
	const text = area.value;
	if (!text.trim()) {
		shown = undefined;
		current = -1;
		reading.replaceChildren();
		found.replaceChildren();
		status.textContent = "";
		return;
	}
	readTimer = setTimeout(async () => {
		readRequest = new AbortController();
		reading.setAttribute("aria-busy", "true");
		try {
			const got = await (await post("/api/read", { text }, readRequest.signal)).json();
			shown = { text, ...got };
			if (current >= shown.words.length) current = -1;
			draw();
			status.textContent = shown.words.length ? "" : "Tekstissä ei ole sanoja.";
		} catch (error) {
			if (error.name === "AbortError") return;
			status.textContent = error.res?.status === 413 ? "Teksti on liian pitkä." : "Tekstiä ei saatu luettua. Yritä hetken päästä uudestaan.";
			console.error("Could not read the text.", error);
		} finally {
			reading.removeAttribute("aria-busy");
		}
	}, 350);
}

addEventListener("ai", () => {
	for (const chip of found.querySelectorAll(".explain-go .chip")) chip.hidden = ai.plus;
});

reading.onclick = (e) => {
	const b = e.target.closest(".w");
	if (b) show(+b.dataset.n);
};

reading.onkeydown = (e) => {
	const b = e.target.closest(".w");
	if (!b || !shown) return;
	const last = shown.words.length - 1;
	const to = { ArrowRight: +b.dataset.n + 1, ArrowLeft: +b.dataset.n - 1, Home: 0, End: last }[e.key];
	if (to === undefined || to < 0 || to > last) return;
	e.preventDefault();
	b.tabIndex = -1;
	const next = reading.querySelector(`[data-n="${to}"]`);
	next.tabIndex = 0;
	next.focus();
	show(to);
};

area.oninput = () => {
	keep();
	readText();
};
readText();
