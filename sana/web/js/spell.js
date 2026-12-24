const mirror = el("mirror");
const found = el("found");
const IGNORE = "sana-ohita";
const KINDS = { typo: "Ei sanakirjassa", case: "Nimi kirjoitetaan isolla", repeat: "Sama sana kahdesti" };
let text = area.value;
let issues = [];
let checked = false;
let typing = false;
let current;
let timer;
let speller;
let ready = false;
let asked;
let ignored = new Set();

try {
	ignored = new Set(JSON.parse(localStorage.getItem(IGNORE)) ?? []);
} catch {}

function make(tag, content, attrs = {}) {
	const node = document.createElement(tag);
	if (content !== undefined) node.textContent = content;
	for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
	return node;
}

const wordOf = (i) => text.slice(i.start, i.end).trim().toLowerCase();

// shift moves the issues past an edit so they stay on their words until the
// text is checked again, and drops the ones the edit touched.
function shift(next) {
	const most = Math.min(text.length, next.length);
	let from = 0;
	while (from < most && text[from] === next[from]) from++;
	let same = 0;
	while (same < most - from && text[text.length - 1 - same] === next[next.length - 1 - same]) same++;
	const to = text.length - same;
	const by = next.length - text.length;
	issues = issues.filter((i) => i.end < from || i.start > to).map((i) => (i.start > to ? { ...i, start: i.start + by, end: i.end + by } : i));
	text = next;
}

// shown are the issues to underline: not ignored words, and not the word
// being typed, which is not done yet.
function shown() {
	const caret = typing && area.selectionStart === area.selectionEnd ? area.selectionStart : -1;
	return issues.filter((i) => !ignored.has(wordOf(i)) && !(i.kind === "typo" && i.end === caret));
}

function draw(list) {
	const out = [];
	let upTo = 0;
	for (const i of list) {
		const mark = make("mark", text.slice(i.start, i.end), { "data-kind": i.kind });
		mark.toggleAttribute("data-current", i === current);
		out.push(text.slice(upTo, i.start), mark);
		upTo = i.end;
	}
	mirror.replaceChildren(...out, `${text.slice(upTo)}\n`);
}

// detail tells about one issue and offers its fixes.
function detail(i) {
	const word = text.slice(i.start, i.end).trim();
	const fixes = make("ul", undefined, { class: "fixes" });
	for (const f of i.fixes ?? []) {
		const li = make("li");
		li.append(make("button", f || "Poista toinen", { type: "button", "data-fix": f }));
		fixes.append(li);
	}
	const more = make("div", undefined, { class: "more" });
	more.append(make("button", "Ohita", { type: "button", "data-ignore": "" }));
	if (i.kind === "typo") more.append(make("a", "Hae sanakirjasta", { href: `/s?q=${encodeURIComponent(word)}` }));
	return [make("h2", word), make("p", KINDS[i.kind], { class: "kind" }), i.fixes?.length ? fixes : make("p", "Ei ehdotuksia."), more];
}

// overview lists every issue, so one click takes to it.
function overview(list) {
	const ul = make("ul", undefined, { class: "issues" });
	list.forEach((i, n) => {
		const b = make("button", undefined, { type: "button", "data-at": n });
		b.append(make("s", text.slice(i.start, i.end).trim()));
		const fix = i.kind === "repeat" ? "poista toinen" : i.fixes?.[0];
		if (fix) b.append(make("span", fix));
		const li = make("li");
		li.append(b);
		ul.append(li);
	});
	return list.length ? [make("h2", "Korjattavaa"), ul] : [];
}

function render() {
	const list = shown();
	const at = area.selectionStart;
	const end = area.selectionEnd;
	current = document.activeElement === area ? list.find((i) => i.start <= at && end <= i.end) : undefined;
	draw(list);
	found.replaceChildren(...(current ? detail(current) : overview(list)));
	found.list = list;
	if (!checked) return;
	const n = list.length;
	status.textContent = !text.trim() ? "" : n ? `${n} ${n === 1 ? "kohta" : "kohtaa"} tarkistettavana.` : "Ei virheitä.";
}

// start gets the speller and the dictionary, once there is a need for them.
function start() {
	if (speller) return;
	const { worker, wasm, words, size } = area.dataset;
	speller = new Worker(worker);
	speller.onmessage = ({ data }) => (data.issues ? answered(data.issues) : data.failed ? failed() : loading(data.loaded));
	speller.onerror = failed;
	speller.postMessage({ wasm, words, size });
}

function loading(percent) {
	if (text.trim()) status.textContent = `Ladataan sanakirjaa… ${percent} %`;
}

function failed() {
	speller.terminate();
	speller = asked = undefined;
	ready = false;
	status.textContent = "Tarkistus ei onnistunut. Päivitä sivu tai yritä hetken päästä uudestaan.";
}

function answered(got) {
	const same = asked === text;
	asked = undefined;
	ready = true;
	if (!same) return ask();
	issues = got;
	checked = true;
	render();
}

// ask has the text checked, or waits for the speller to be done with the one
// before it.
function ask() {
	if (asked !== undefined || !text.trim()) return;
	start();
	if (!ready) status.textContent = "Ladataan sanakirjaa…";
	asked = text;
	speller.postMessage(text);
}

function check() {
	clearTimeout(timer);
	checked = !text.trim();
	if (checked) issues = [];
	else timer = setTimeout(ask, 300);
}

// replace puts s in place of text[start:end] so that undo can take it back.
function replace(start, end, s) {
	area.focus();
	area.setSelectionRange(start, end);
	if (!document.execCommand(s ? "insertText" : "delete", false, s)) {
		area.setRangeText(s, start, end, "end");
		area.dispatchEvent(new Event("input"));
	}
}

area.oninput = (event) => {
	keep();
	typing = event.inputType?.startsWith("insert") && event.inputType !== "insertFromPaste";
	shift(area.value);
	check();
	render();
};
area.onfocus = start;
area.onclick = () => {
	typing = false;
	render();
};
area.onkeyup = (event) => {
	if (/^(Arrow|Home|End|Page)/.test(event.key)) typing = false;
	render();
};
area.onblur = () => {
	typing = false;
	setTimeout(render, 200);
};

found.onmousedown = (event) => {
	if (event.target.closest("button")) event.preventDefault();
};
found.onclick = (event) => {
	const b = event.target.closest("button");
	if (!b) return;
	if (b.dataset.at !== undefined) {
		const i = found.list[+b.dataset.at];
		area.focus();
		area.setSelectionRange(i.start, i.end);
		render();
	} else if (b.dataset.fix !== undefined && current) {
		replace(current.start, current.end, current.kind === "repeat" ? "" : b.dataset.fix);
	} else if (b.dataset.ignore !== undefined && current) {
		ignored.add(wordOf(current));
		try {
			localStorage.setItem(IGNORE, JSON.stringify([...ignored]));
		} catch {}
		area.focus();
		render();
	}
};
el("copy").onclick = () => copy(area.value);
check();
render();
