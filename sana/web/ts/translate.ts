import { ai, countAI, counted, refused, tili } from "./ai.ts";
import { $$, button, el, isAbort, make, recall, store } from "./dom.ts";
import { event } from "./event.ts";
import { Refusal, area, copy, keep, post, status } from "./write.ts";

/** Translation is one that was made: what was asked, and what was said for it. */
interface Translation {
	text: string;
	to: string;
	said: string;
	meaning?: string;
}

const out = el("out");
const meaning = el("meaning");
const past = el("past");
const list = el("history");
const go = el("go");
const pills = $$("[data-to]");
const ABROAD = "sana-kohde";
const PAST = "sana-kaannokset";
const PAST_MOST = 50;
const NAMES: Record<string, string> = { fi: "suomeksi", en: "englanniksi", sv: "ruotsiksi", et: "viroksi", de: "saksaksi", fr: "ranskaksi", es: "espanjaksi", ru: "venäjäksi" };
const FREE_MAX = area.maxLength;
const HINTS = {
	fi: "ja ei mä sä että kun mut mutta joo nyt oon olen oot olet tää tämä mitä kyllä vaan vain niin ku sit sitten jos minä sinä hän me te he oli olla voi voisitko kiitos moi hei ihan tosi siis vielä myös",
	sv: "och jag det är inte att vi du han hon som för med ska har på så nu kan till vad hur men eller mig dig hej tack också bara när",
	en: "the and is you i to it that of in for my me be im i’m i'm can just if not are was have will your what this with so do see soon too been there here three free thanks",
};
const words = Object.entries(HINTS).map(([lang, all]) => [lang as keyof typeof HINTS, new Set(all.split(" "))] as const);
let to = "";
let chosen = false;
let shown = "";
let request: AbortController | undefined;

/** guess tells the language of a text, or nothing if it can't. */
function guess(text: string): string {
	const score = { fi: 0, sv: 0, en: 0 };
	for (const w of text.toLowerCase().match(/[\p{L}'’]+/gu) ?? []) {
		const langs = words.filter(([, known]) => known.has(w));
		for (const [lang] of langs) score[lang] += 2;
		if (w.includes("å")) score.sv += 3;
		if (langs.length) continue;
		// English has ee and oo too, but no Finnish word ends like "good" or "meeting".
		if (/(ee|oo)([dfkmp]s?|\w*ing)$/.test(w)) score.en += 1;
		else if (/aa|ee|ii|oo|uu|yy|[äö]/.test(w)) score.fi += 1;
	}
	const [best, most] = Object.entries(score).reduce((a, b) => (b[1] > a[1] ? b : a));
	return most ? best : "";
}

/** allowed says whether the user may translate into the language of a pill. */
const allowed = (p?: HTMLElement) => p !== undefined && (ai.plus || p.dataset.plus === undefined);
const pillOf = (lang: string | null) => pills.find((p) => p.dataset.to === lang);

/** abroad is the language other than Finnish chosen last, if it is allowed. */
function abroad(): string {
	try {
		const lang = localStorage.getItem(ABROAD);
		if (lang && lang !== "fi" && allowed(pillOf(lang))) return lang;
	} catch {}
	return "en";
}

function pick(lang: string): void {
	to = lang;
	for (const p of pills) p.ariaChecked = `${p.dataset.to === lang}`;
	go.textContent = `Käännä ${NAMES[lang]}`;
}

function follow(): void {
	if (!area.value.trim()) chosen = false;
	if (chosen) return;
	const from = guess(area.value);
	pick(from === "fi" ? abroad() : from ? "fi" : to || abroad());
}

function show(said: string, lang: string, means?: string): void {
	shown = said;
	out.lang = lang;
	out.textContent = said;
	meaning.textContent = means ? `Merkitys: ${means}` : "";
	meaning.hidden = !means;
}

/** recent gives a Plus user's translations, which stay in this browser, newest first. */
function recent(): Translation[] {
	const all = recall<Translation[]>(PAST);
	return Array.isArray(all) ? all.filter((t) => typeof t?.text === "string" && typeof t.said === "string" && Object.hasOwn(NAMES, t.to)) : [];
}

function remember(all: Translation[]): void {
	store(PAST, all.length ? all : undefined);
	draw();
}

function again(t: Translation): void {
	area.value = t.text;
	keep();
	chosen = true;
	pick(t.to);
	show(t.said, t.to, t.meaning);
	area.focus();
}

function draw(): void {
	past.hidden = !ai.plus;
	if (!ai.plus) return;
	const row = (t: Translation) => {
		const b = button("", () => again(t));
		b.append(make("span", {}, t.text), make("span", {}, `${NAMES[t.to]}: ${t.said}`));
		return make("li", {}, b);
	};
	list.replaceChildren(...recent().map(row));
}

/** used tells how a translation went, and nothing of its text. */
const used = (to: string, result: string, more = {}) => event("tool used", { tool: "translate", to, plus: ai.plus, result, ...more });

async function failed(error: unknown, lang: string): Promise<void> {
	const res = error instanceof Refusal ? error.res : undefined;
	const told = await res?.json().catch(() => undefined);
	if (refused(told)) return used(lang, "limit", { out: told.out });
	used(lang, res?.status === 413 ? "too long" : res?.status === 429 ? "too many" : "failed");
	if (res?.status === 413 && !ai.plus) status.replaceChildren("Teksti on liian pitkä. ", tili("Plussalla"), " voit kääntää pidempiä tekstejä.");
	else if (res?.status === 413) status.textContent = "Teksti on liian pitkä.";
	else if (res?.status === 429) status.textContent = "Liikaa käännöksiä kerralla. Odota hetki.";
	else status.textContent = "Käännös ei juuri nyt onnistunut.";
	console.error("Could not translate the text.", error);
}

async function translate(): Promise<void> {
	const text = area.value.trim();
	if (!text) {
		status.textContent = "Kirjoita ensin jotain käännettävää.";
		return;
	}
	request?.abort();
	request = new AbortController();
	out.ariaBusy = "true";
	status.textContent = "Käännetään…";
	const lang = to;
	try {
		const told = await post("/api/translate", { text, to: lang }, request.signal);
		show(told.text, lang, told.meaning);
		status.textContent = "";
		counted(told);
		used(lang, "ok");
		if (told.plus) remember([{ text, to: lang, said: told.text, meaning: told.meaning }, ...recent().filter((o) => o.text !== text || o.to !== lang)].slice(0, PAST_MOST));
	} catch (error) {
		if (!isAbort(error)) await failed(error, lang);
	} finally {
		out.ariaBusy = null;
	}
}

for (const p of pills) {
	p.onclick = () => {
		if (!allowed(p)) {
			status.replaceChildren("Lisää kieliä saat ", tili("Plussalla"), ".");
			return;
		}
		chosen = true;
		pick(p.dataset.to!);
		if (to !== "fi") {
			try {
				localStorage.setItem(ABROAD, to);
			} catch {}
		}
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
window.addEventListener("ai", () => {
	area.maxLength = ai.plus ? +area.dataset.plusMax! : FREE_MAX;
	for (const chip of $$(".pills .chip")) chip.hidden = ai.plus;
	if (!allowed(pillOf(to))) chosen = false;
	follow();
	draw();
});
el("forget").onclick = () => remember([]);
el("copy").onclick = () => copy(shown);
follow();
countAI();
