const out = el("out");
const meaning = el("meaning");
const past = el("past");
const list = el("history");
const go = el("go");
const pills = [...document.querySelectorAll("[data-to]")];
const ABROAD = "sana-kohde";
const PAST = "sana-kaannokset";
const PAST_MOST = 50;
const NAMES = { fi: "suomeksi", en: "englanniksi", sv: "ruotsiksi", et: "viroksi", de: "saksaksi", fr: "ranskaksi", es: "espanjaksi", ru: "venäjäksi", uk: "ukrainaksi" };
const FREE_MAX = area.maxLength;
const HINTS = {
	fi: "ja ei mä sä että kun mut mutta joo nyt oon olen oot olet tää tämä mitä kyllä vaan vain niin ku sit sitten jos minä sinä hän me te he oli olla voi voisitko kiitos moi hei ihan tosi siis vielä myös",
	sv: "och jag det är inte att vi du han hon som för med ska har på så nu kan till vad hur men eller mig dig hej tack också bara när",
	en: "the and is you i to it that of in for my me be im i’m i'm can just if not are was have will your what this with so do"
};
const words = Object.fromEntries(Object.entries(HINTS).map(([k, v]) => [k, new Set(v.split(" "))]));
let to;
let chosen = false;
let shown = "";
let request;

function guess(text) {
	const score = { fi: 0, sv: 0, en: 0 };
	for (const w of text.toLowerCase().match(/[\p{L}'’]+/gu) ?? []) {
		for (const k in words) if (words[k].has(w)) score[k] += 2;
		if (/(aa|ee|ii|oo|uu|yy|ää|öö)/.test(w) || /[äö]/.test(w)) score.fi += 1;
		if (/å/.test(w)) score.sv += 3;
	}
	const best = Object.keys(score).reduce((a, b) => (score[b] > score[a] ? b : a));
	return score[best] ? best : "";
}

// allowed says whether the user may translate into the language of a pill.
const allowed = (p) => Boolean(p) && (ai.plus || p.dataset.plus === undefined);

// abroad is the language other than Finnish chosen last, if it is allowed.
function abroad() {
	try {
		const lang = localStorage.getItem(ABROAD);
		if (lang !== "fi" && allowed(pills.find((p) => p.dataset.to === lang))) return lang;
	} catch {}
	return "en";
}

function pick(lang) {
	to = lang;
	out.lang = lang;
	for (const p of pills) p.setAttribute("aria-checked", p.dataset.to === lang);
	go.textContent = `Käännä ${NAMES[lang]}`;
}

function follow() {
	if (!area.value.trim()) chosen = false;
	if (chosen) return;
	const from = guess(area.value);
	pick(from === "fi" ? abroad() : from ? "fi" : (to ?? abroad()));
}

function show(said, means) {
	shown = said;
	out.textContent = said;
	meaning.textContent = means ? `Merkitys: ${means}` : "";
	meaning.hidden = !means;
}

// The history of a Plus user's translations stays in this browser, newest
// first.
function recall() {
	try {
		const all = JSON.parse(localStorage.getItem(PAST));
		if (Array.isArray(all)) return all.filter((t) => typeof t?.text === "string" && typeof t.said === "string" && Object.hasOwn(NAMES, t.to));
	} catch {}
	return [];
}

function store(all) {
	try {
		if (all.length) localStorage.setItem(PAST, JSON.stringify(all));
		else localStorage.removeItem(PAST);
	} catch {}
	draw();
}

function remember(t) {
	store([t, ...recall().filter((o) => o.text !== t.text || o.to !== t.to)].slice(0, PAST_MOST));
}

function draw() {
	past.hidden = !ai.plus;
	if (!ai.plus) return;
	list.replaceChildren(
		...recall().map((t) => {
			const b = Object.assign(document.createElement("button"), { type: "button" });
			b.append(Object.assign(document.createElement("span"), { textContent: t.text }), Object.assign(document.createElement("span"), { textContent: `${NAMES[t.to]}: ${t.said}` }));
			b.onclick = () => {
				area.value = t.text;
				keep();
				chosen = true;
				pick(t.to);
				show(t.said, t.meaning);
				area.focus();
			};
			const li = document.createElement("li");
			li.append(b);
			return li;
		})
	);
}

async function translate() {
	const text = area.value.trim();
	if (!text) {
		status.textContent = "Kirjoita ensin jotain käännettävää.";
		return;
	}
	request?.abort();
	request = new AbortController();
	out.setAttribute("aria-busy", true);
	status.textContent = "Käännetään…";
	try {
		const told = await (await post("/api/translate", { text, to }, request.signal)).json();
		show(told.text, told.meaning);
		status.textContent = "";
		counted(told);
		if (told.plus) remember({ text, to, said: told.text, meaning: told.meaning });
	} catch (error) {
		if (error.name === "AbortError") return;
		const told = await error.res?.json().catch(() => ({}));
		if (refused(told)) return;
		if (error.res?.status === 413 && !ai.plus) status.replaceChildren("Teksti on liian pitkä. ", tili("Plussalla"), " voit kääntää pidempiä tekstejä.");
		else status.textContent = /HTTP 429/.test(error.message) ? "Liikaa käännöksiä kerralla. Odota hetki." : /HTTP 413/.test(error.message) ? "Teksti on liian pitkä." : "Käännös ei juuri nyt onnistunut.";
		console.error("Could not translate the text.", error);
	} finally {
		out.removeAttribute("aria-busy");
	}
}

for (const p of pills) {
	p.onclick = () => {
		if (!allowed(p)) {
			status.replaceChildren("Lisää kieliä saat ", tili("Plussalla"), ".");
			return;
		}
		chosen = true;
		pick(p.dataset.to);
		if (to !== "fi") {
			try {
				localStorage.setItem(ABROAD, to);
			} catch {}
		}
		if (shown && area.value.trim()) translate();
	};
}

area.oninput = () => {
	keep();
	follow();
};
area.onkeydown = (e) => {
	if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
		e.preventDefault();
		translate();
	}
};
go.onclick = translate;
addEventListener("ai", () => {
	area.maxLength = ai.plus ? +area.dataset.plusMax : FREE_MAX;
	for (const chip of document.querySelectorAll(".pills .chip")) chip.hidden = ai.plus;
	if (!allowed(pills.find((p) => p.dataset.to === to))) chosen = false;
	follow();
	draw();
});
el("forget").onclick = () => store([]);
el("copy").onclick = () => copy(shown);
follow();
