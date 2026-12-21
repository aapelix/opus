// Sanat: the words of today's Finnish, filtered in the browser. The words
// come in one static file for each first letter, fetched only when needed.
const root = document.querySelector(".explore");
const files = new Map(JSON.parse(root.dataset.files));
const form = document.getElementById("filters");
const count = document.getElementById("count");
const results = document.getElementById("results");
const more = document.getElementById("more");
const PAGE = 300;
const loaded = new Map();
const order = new Intl.Collator("fi");
let shown = [];
let upTo = 0;
let run = 0;
let timer;

// load gives the words of a letter as [word, syllables, classes].
function load(letter) {
	if (!loaded.has(letter)) {
		const got = fetch(files.get(letter))
			.then((res) => {
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				return res.text();
			})
			.then((text) =>
				text
					.split("\n")
					.filter(Boolean)
					.map((line) => {
						const [w, s, p] = line.split("\t");
						return [w, +s, +p];
					})
			);
		got.catch(() => loaded.delete(letter));
		loaded.set(letter, got);
	}
	return loaded.get(letter);
}

function settings() {
	const f = new FormData(form);
	const q = {};
	for (const [k, v] of f) if (v.trim()) q[k] = v.trim().toLowerCase();
	return q;
}

// matcher turns a pattern into a regular expression: ? is one letter and
// * anything. A pattern without them matches the start of a word.
function matcher(p) {
	if (!p) return null;
	const wild = /[?*]/.test(p);
	const body = [...p].map((c) => (c === "?" ? "." : c === "*" ? ".*" : c.replace(/[.+^${}()|[\]\\]/g, "\\$&"))).join("");
	return new RegExp(`^${body}${wild ? "$" : ""}`, "u");
}

function harmony(w) {
	const back = /[aou]/.test(w);
	const front = /[äöy]/.test(w);
	if (back && front) return "molemmat";
	if (back) return "taka";
	if (front) return "etu";
	return "ei";
}

const palindrome = (w) => w === [...w].reverse().join("");
const backwards = (w) => [...w].reverse().join("");

function keep(q) {
	const re = matcher(q.kuvio);
	const least = +q.vahintaan || 0;
	const most = +q.enintaan || Infinity;
	const syllables = +q.tavuja || 0;
	return ([w, s, p]) =>
		(!re || re.test(w)) &&
		w.length >= least &&
		w.length <= most &&
		(!syllables || s === syllables) &&
		(!q.luokka || (q.luokka === "muu" ? !(p & 15) : p & +q.luokka)) &&
		(!q.sointu || harmony(w) === q.sointu) &&
		(!q.palindromi || (w.length > 1 && palindrome(w)));
}

function sort(ws, by) {
	if (by === "takaperin") {
		const back = new Map(ws.map(([w]) => [w, backwards(w)]));
		return ws.sort((a, b) => order.compare(back.get(a[0]), back.get(b[0])));
	}
	if (by === "pisin") return ws.sort((a, b) => b[0].length - a[0].length);
	if (by === "lyhyin") return ws.sort((a, b) => a[0].length - b[0].length);
	return ws;
}

// letters gives the files a search needs: the pattern's first letter, or all.
function letters(q) {
	const first = q.kuvio?.[0];
	if (first && files.has(first)) return [first];
	if (first && !/[?*]/.test(first)) return [];
	return [...files.keys()];
}

function draw() {
	const next = shown.slice(upTo, upTo + PAGE).map(([w]) => {
		const li = document.createElement("li");
		const a = document.createElement("a");
		a.href = `/w/${encodeURIComponent(w)}`;
		a.textContent = w;
		li.append(a);
		return li;
	});
	results.append(...next);
	upTo += next.length;
	more.hidden = upTo >= shown.length;
}

async function update() {
	const q = settings();
	const url = new URLSearchParams(q).toString();
	history.replaceState(null, "", url ? `?${url}` : location.pathname);
	const mine = ++run;
	results.replaceChildren();
	more.hidden = true;
	shown = [];
	upTo = 0;
	if (!Object.keys(q).length) {
		count.textContent = "Valitse kirjain tai kirjoita kuvio.";
		return;
	}
	const need = letters(q);
	if (need.some((l) => !loaded.has(l))) count.textContent = "Ladataan sanoja…";
	let lists;
	try {
		lists = await Promise.all(need.map(load));
	} catch {
		if (mine === run) count.textContent = "Sanoja ei saatu ladattua. Yritä uudestaan.";
		return;
	}
	if (mine !== run) return;
	shown = sort(lists.flat().filter(keep(q)), q.jarj);
	count.textContent = `${shown.length.toLocaleString("fi-FI")} ${shown.length === 1 ? "sana" : "sanaa"}`;
	draw();
}

// show fills the form from a query string and searches with it.
function show(search) {
	const q = new URLSearchParams(search);
	for (const el of form.elements) {
		if (!el.name) continue;
		if (el.type === "checkbox") el.checked = q.get(el.name) === el.value;
		else el.value = q.get(el.name) ?? "";
	}
	update();
}

form.addEventListener("input", () => {
	clearTimeout(timer);
	timer = setTimeout(update, 150);
});
form.addEventListener("submit", (e) => {
	e.preventDefault();
	update();
});
more.onclick = draw;
for (const b of document.querySelectorAll("[data-q]")) b.onclick = () => show(b.dataset.q);
show(location.search);
