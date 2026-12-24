// Tests the built engine and site: node --test engine/test.mjs, after make
// dist. SAVE=1 saves the engine's answers as the right ones, in answers.txt.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import { Wasm } from "../cloudflare/engine/wasm.js";
import { toForm, toMeaning } from "../cloudflare/site/link.js";
import { report } from "../cloudflare/site/report.js";

const DIST = new URL("../dist/", import.meta.url);
const ANSWERS = new URL("answers.txt", import.meta.url);
const ROUNDS = 40; // as in cloudflare/engine/index.js
const HEADERS = ["content-type", "cache-control", "cloudflare-cdn-cache-control", "location", "x-content-type-options"];

const read = (name) => readFileSync(new URL(name, DIST));
const file = (name) => (existsSync(new URL(`engine/${name}`, DIST)) ? new Uint8Array(read(`engine/${name}`)).buffer : undefined);

/** open starts an engine with every block at hand, or with none. */
function open(whole) {
	const got = new Map();
	const peek = (name) => got.get(name) ?? (whole ? file(name) : undefined);
	const engine = new Wasm(new WebAssembly.Module(read("engine.wasm")), JSON.parse(read("data.json")), peek);
	engine.parts().forEach(({ name, at }) => engine.put(at, file(name)));
	engine.start();
	return (method, path, body) => {
		got.clear();
		for (let i = 0; i < ROUNDS; i++) {
			const answer = engine.handle(method, path, body);
			if (!answer.missing) return { status: answer.status, headers: new Headers(answer.headers), body: new TextDecoder().decode(answer.body) };
			answer.missing.forEach((name) => got.set(name, file(name)));
		}
		assert.fail("too many rounds");
	};
}

const ask = open(true);
const get = (path) => ask("GET", path).body;
const post = (name, body) => JSON.parse(ask("POST", `/api/${name}`, JSON.stringify(body)).body);

function sentences() {
	const pages = [1, 90, 900, 4000, 9000, 14000].map((n) => get(`/esimerkit?sivu=${n}`));
	const texts = pages.flatMap((p) => [...p.matchAll(/<p class="text">(.*?)<\/p>/g)].map((m) => m[1]));
	return texts.map((t) => t.replace(/<.*?>/g, "").replaceAll("&#34;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&"));
}

function* asks() {
	const words = "|kala|kala*|\"pitkin matkaa\"|\"ja on\"|\"ei se, joka\"|a*|ja|kis* kas*|syödä leipää|\"kuin kala\" vesi|xyzzy|\"-\"|k* s* t* p* v* m* h* a*|<b>&'";
	for (const q of words.split("|"))
		for (const lahde of ["", "kirjat", "sananlaskut"])
			for (const jarj of ["", "aakkoset", "lyhyin", "pisin", "uusin", "vanhin"])
				for (const sivu of ["", "40"]) yield ["GET", `/esimerkit?${new URLSearchParams({ q, lahde, jarj, sivu })}`];
	const lines = sentences();
	for (const w of ["", "ka", "kissan", "kisss", "kalamaljakko", "ei", "xqzw", "Kuusi", "talossanikin", ...lines.map((l) => l.split(" ").at(-1))]) {
		const q = encodeURIComponent(w);
		yield ["GET", `/s?q=${q}`];
		yield ["GET", `/api/suggest?q=${encodeURIComponent(w.slice(0, 4))}`];
		if (/^\p{L}+$/u.test(w)) yield ["GET", `/api/form/kissa/${q}`];
	}
	for (const [i, text] of lines.entries()) {
		const typos = text.replace(/(\p{L}{3})(\p{L})/gu, (all, a, b, at) => (at % 5 ? all : a + b + b));
		for (const [path, body] of [
			["marks", { text }],
			["spell", { text: typos }],
			["alternatives", { sentence: text, word: text.split(" ")[i % 3] ?? "" }],
			["funny", { text, seed: i, seen: [i, 2 * i], amount: (i % 7) - 3, tone: (i % 5) - 2, rude: (i % 3) - 1 }]
		])
			yield ["POST", `/api/${path}`, JSON.stringify(body)];
	}
	for (const body of ["", "{", "[]", '{"text":1}', '{"text":"a","x":2}', '{"text":"\\ud800"}', JSON.stringify({ text: "ä".repeat(10_001) })])
		yield ["POST", "/api/funny", body];
	yield ["GET", "/api/nothing"];
}

/** hash leaves out what surrounds the content of a page. */
function hash({ status, headers, body }) {
	const shown = [status, ...HEADERS.map((h) => headers.get(h)), body.slice(Math.max(body.indexOf("<main"), 0)).replace(/<footer class="foot">.*?<\/footer>/s, "")].join("\n");
	return createHash("sha256").update(shown).digest("hex").slice(0, 8);
}

test("the engine answers as before, also with no block at hand", () => {
	const empty = open(false);
	const all = {};
	const before = existsSync(ANSWERS) ? Object.fromEntries(readFileSync(ANSWERS, "utf8").trim().split("\n").map((l) => l.split(": "))) : {};
	const differ = [];
	for (const a of asks()) {
		const path = a[1].split("?")[0].replace(/(form)\/.*/, "$1");
		const got = hash(ask(...a));
		assert.equal(hash(empty(...a)), got, a.join(" "));
		const at = (all[path] ??= "").length;
		if (before[path]?.slice(at, at + 8) !== got) differ.push(a.join(" ").slice(0, 200));
		all[path] += got;
	}
	if (process.env.SAVE) return writeFileSync(ANSWERS, Object.entries(all).map((x) => `${x.join(": ")}\n`).join(""));
	assert.equal(differ.length, 0, `${differ.length} differ:\n${differ.slice(0, 20).join("\n")}`);
});

test("text is escaped", () => {
	for (const p of ["/s?q=", "/esimerkit?q=", "/api/suggest?q="]) assert.doesNotMatch(get(`${p}%22%3E%3Cimg+src%3Dx%3E`), /<img src=x>/);
	assert.doesNotMatch(ask("POST", "/api/alternatives", '{"sentence":"<img src=x>","word":"<img src=x>"}').body, /<img src=x>/);
});

test("long text is refused", () => {
	const long = "ä".repeat(10_000);
	for (const [text, want] of [[long, 200], [`a${long}`, 413], ["a".repeat(1 << 20), 413]])
		for (const path of ["spell", "marks"]) assert.equal(ask("POST", `/api/${path}`, JSON.stringify({ text })).status, want);
});

test("common words are suggested first", () => {
	for (const [q, want] of Object.entries({ ka: "kala", kissa: "kissa", KOIR: "koira", kan: "kana" })) assert.match(get(`/api/suggest?q=${q}`), new RegExp(`>${want}<`));
	for (const q of ["", "k", "xqzw"]) assert.equal(get(`/api/suggest?q=${q}`), "");
});

test("phrases match whole words", () => {
	const lines = sentences();
	const phrase = lines.find((l) => /^\p{L}+ \p{L}+ /u.test(l)).split(" ").slice(0, 2).join(" ");
	const found = get(`/esimerkit?q=${encodeURIComponent(`"${phrase}"`)}`).replace(/<.*?>/g, "");
	assert.ok(found.includes(phrase));
});

test("words are found by their forms", () => {
	for (const pair of "veljen veli|neljännen neljäs|lunta lumi|vuonna vuosi|tiennyt tietää|ruuan ruoka|kyseessä kyse|eivät ei|eivätkä eikä|talvisodan talvisota|eduskuntavaaleissa eduskuntavaalit|kaksivuotiaan kaksivuotias|jossain jokin|analyysia analyysi".split("|")) {
		const [form, lemma] = pair.split(" ");
		assert.match(get(`/s?q=${encodeURIComponent(form)}`), new RegExp(`/${encodeURIComponent(lemma)}["#?]|/${lemma}["#?]`), pair);
	}
});

test("forms are explained", () => {
	const sums = (lemma, form) => {
		const page = get(`/api/form/${encodeURIComponent(lemma)}/${encodeURIComponent(form)}`);
		return [...page.matchAll(/<p class="sum">(.*?)<\/p>/g)].map((m) => m[1].replace(/<.*?>/g, ""));
	};
	const cases = `talo talossanikin talo + ssa + ni + kin
		kissa kissoissammekaan kissa + i + ssa + mme + kaan
		käsi käteensä käsi + e + nsä
		vaimo vaimoineen vaimo + i + ne + en
		sinä sinäkinkö sinä + kin + kö
		ei eivätköhän eivät + kö + hän
		kanssa kanssaan kanssa + an
		jokin jossainkin jossain + kin
		suuri suuremmassakin suuri + mpi + ssa + kin
		olla ollessaan olla + e + ssa + an
		olla olisinkohan olla + isi + n + ko + han
		saada saadakseen saada + kse + en
		tehdä tekemäisilläni tehdä + mäisillä + ni
		tehdä tehtyään tehdä + ty + ä + än
		käyttää käytettäisi käyttää + ttäisi
		menestyä menestyneimmistä menestyä + nyt + in + i + stä`;
	for (const line of cases.split("\n")) {
		const [lemma, form, ...sum] = line.trim().split(" ");
		assert.ok(sums(lemma, form).includes(sum.join(" ")), `${form}: ${sums(lemma, form)}`);
		assert.match(get(`/s?q=${encodeURIComponent(form)}`), new RegExp(`/w/${encodeURIComponent(lemma)}\\?muoto=`), form);
	}
	assert.deepEqual(sums("liu'uttaa", "liu'uttaisin"), ["liu'uttaa + isi + n".replace("'", "&#39;")]);
	assert.match(get("/s?q=sin%C3%A4kink%C3%B6").replace(/<.*?>/g, " "), /sinä +muoto.* se +muoto/);
	assert.match(get("/api/form/puhua/puhuu"), /<dt>puhuu<\/dt><dd>hän, preesens</);
	assert.match(get("/s?q=kalamaljakossanikin").replace(/<.*?>/g, ""), /kala \+ maljakko \+ ssa \+ ni \+ kin/);
	for (const form of ["talo", "Talo", "kissan", "talosanikin"]) assert.equal(get(`/api/form/talo/${form}`), "");
});

/** speller runs the worker of the proofreader's page with the built files. */
async function speller() {
	const address = (name) => page("oikoluku").match(`"/(a/[^"]*/${name})"`)[1];
	let answered;
	const worker = {
		TextEncoder, TextDecoder, TransformStream, DecompressionStream, Response, WebAssembly, console,
		fetch: async (path) => new Response(read(`site/${path}`)),
		postMessage: (m) => m.loaded || answered(m)
	};
	runInNewContext(read(`site/${address("speller.js")}`).toString(), worker);
	await worker.onmessage({ data: { wasm: address("engine.wasm"), words: address("spell.bin") } });
	return (text) =>
		new Promise((done) => {
			answered = done;
			worker.onmessage({ data: text });
		});
}

test("the browser checks spelling as the engine does", async () => {
	const check = await speller();
	const lines = sentences();
	const typos = lines.map((l) => l.replace(/(\p{L}{3})(\p{L})/gu, "$2$1"));
	for (const text of ["", "😀 Menin kauppan.", "Paiva oli kaunis helsingissä ja ja.", ...lines, ...typos, lines.join("\n").slice(0, 10_000)]) {
		const { issues } = await check(text);
		assert.equal(JSON.stringify(issues), JSON.stringify(post("spell", { text })), text);
	}
	assert.match(page("oikoluku"), /<section class="[^"]*ph-no-capture/, "analytics would see the words");
});

test("spelling", () => {
	const check = (text) => new Map(post("spell", { text }).map((i) => [text.slice(i.start, i.end), i]));
	for (const [text, word, fix] of [
		["😀 Menin kauppan.", "kauppan", "kaupan"],
		["Paiva oli kaunis.", "Paiva", "Päivä"],
		["Se on jarjestelma.", "jarjestelma", "järjestelmä"],
		["Ksisa söi.", "Ksisa", "Kissa"],
		["Olen väsyny.", "väsyny", "väsynyt"],
		["Kirjasotojärjestelmä kaatui.", "Kirjasotojärjestelmä", "Kirjastojärjestelmä"],
		["Tämä on kirjotus.", "kirjotus", "kirjoitus"]
	])
		assert.equal(check(text).get(word)?.fixes[0], fix, text);
	assert.equal(check("Söin ja ja join.").get(" ja").kind, "repeat");
	for (const name of ["Helsingissä", "Turussa", "Espoossakin", "Yhdysvalloissa", "Valko-Venäjälle", "Berliini", "Liisan"]) {
		const small = name.toLowerCase();
		assert.deepEqual(check(`Se on ${small}.`).get(small), { start: 6, end: 6 + name.length, kind: "case", fixes: [name] });
	}
	for (const text of [
		"SUOMEN KILEI",
		"Kotikaupunkini on kaunis, ja koirankopissakin oli tilaa.",
		"Hän sanoi ollessaan kotona, ettei häntä käytetä enää.",
		"Useimmat kielten opettajat ovat suurempia kuin suurimmat.",
		"Aiheuttamia ongelmia oli monia, eikä niitä ratkaistu nopeasti.",
		"Esim. tämä, jne. EU:n jäsenmaat 1990-luvulla, www.example.com ja mail@x.fi.",
		"Matti ja Virtanen asuvat suomenkielisessä kaupungissa kahteenkymmeneen asti.",
		"Sähkö-auto ja ylä- ja alapää sekä en, et ja eivätkä.",
		"Ruokaa ei ollut, joten söimme joitain eväitä.",
		"Oulussa sataa. Euroopan maat. Virtasen Tomi asuu Kanadassa. Kanadan talvi on kylmä.",
		"Puhun suomea, ruotsia ja saksaa. Malta mielesi, perun matkan ja louhin kiveä kalliomäellä."
	])
		assert.deepEqual([...check(text).keys()], []);
});

const LEVELS = [-2, 0, 2];
const SETTINGS = LEVELS.flatMap((amount) => LEVELS.flatMap((tone) => [-1, 0, 1].map((rude) => ({ amount, tone, rude }))));
const TEXTS = [
	"Eilen kävin kaupassa ja ostin maitoa. Matkalla kotiin alkoi sataa, enkä löytänyt sateenvarjoa. Kun pääsin kotiin, kissa oli syönyt kinkun pöydältä. Olin todella vihainen, mutta en jaksanut siivota. Lopulta menin nukkumaan.",
	"Muistutus: hammaslääkäri tiistaina 14.3. klo 9.15. Peruuta aika viimeistään vuorokautta ennen.",
	"Suomi on tasavalta. Pääkaupunki on Helsinki, ja siellä asuu noin 680 000 ihmistä. Suomessa on yli 100 000 järveä. Suomi itsenäistyi vuonna 1917.",
	"Moi, tuletko Villen kanssa leffaan kello 18.30? Lippu maksaa 12,50 euroa!",
	"Kokous on perjantaina. Olen siellä kello 9.",
	"Keitä 500 g perunoita. Kuori ja paloittele ne. Sekoita joukkoon 2 dl kermaa."
];

const swapped = (p) => p.at < p.options.length;
function tell(q) {
	const told = post("funny", q);
	return { ...told, text: told.pieces.map((p) => (swapped(p) ? p.options[p.at] : p.text)).join("") };
}
const seeds = (n) => Array.from({ length: n }, (_, seed) => seed);

test("funny texts keep the facts", () => {
	for (const q of SETTINGS)
		for (const text of TEXTS)
			for (const seed of seeds(20)) {
				const got = tell({ ...q, text, seed }).text;
				const facts = [...text.matchAll(/\d[\d.,: ]*\d|\d|Helsinki|Suomessa|Villen|perjantaina|tiistaina/g)];
				for (const [fact] of facts) assert.ok(got.includes(fact), `lost ${fact}: ${got}`);
				assert.doesNotMatch(got, /[{}|]| {2}/);
			}
});

test("funny texts joke about death too", () => {
	for (const q of SETTINGS) {
		const ways = new Set();
		for (const seed of seeds(60))
			for (const p of tell({ ...q, text: "Vaimoni kuoli.", seed }).pieces.filter((p) => /kuol|vaimo/i.test(p.text))) {
				assert.ok(swapped(p), `left ${p.text} alone`);
				if (/kuol/i.test(p.text)) ways.add(p.options[p.at]);
			}
		assert.ok(ways.size >= 15);
	}
});

test("funny texts keep the grammar", () => {
	for (const [text, has] of [
		["Mieheni kuoli syöpään.", " syövän takia"],
		["Ukki kuoli kirjastoon.", " kirjastossa"],
		["Anna ja Pekka menivät naimisiin.", "anna ja pekka menivät naimisiin"],
		["Otin yhteyttä pankkiin.", "otin yhteyttä"],
		["Kun söin, en jaksanut lukea.", "en jaksanut "]
	])
		for (const seed of seeds(40)) assert.ok(tell({ text, seed }).text.toLowerCase().includes(has), text);
});

test("the settings of funny texts matter", () => {
	const all = (q) => seeds(60).map((seed) => tell({ ...q, text: TEXTS[0], seed }));
	const words = (q) => all(q).map((t) => t.text.toLowerCase()).join(" ");
	const counts = [-2, -1, 0, 1, 2].map((amount) => all({ amount }).flatMap((t) => t.pieces.filter(swapped)).length);
	counts.slice(1).forEach((n, i) => assert.ok(n > counts[i], counts.join(" ")));
	const swearing = /pers[ei]|paska|helvet|perkele|saatana/;
	assert.doesNotMatch(words({ amount: 2, rude: -1 }), swearing);
	assert.match(words({ amount: 2, rude: 1 }), swearing);
	const [casual, grand] = [words({ tone: -2 }), words({ tone: 2 })];
	assert.match(casual, /himaan/);
	assert.doesNotMatch(casual, /kotilieden/);
	assert.match(grand, /kotilieden/);
	assert.doesNotMatch(grand, /himaan/);
});

test("funny texts repeat only when asked", () => {
	const q = { text: TEXTS[0], seed: 42 };
	assert.deepEqual(tell(q), tell(q));
	const said = [];
	let seen = [];
	for (const seed of seeds(10)) {
		const { told, pieces } = tell({ ...q, seed, seen });
		seen = [...told, ...seen];
		said.push(...pieces.filter((p) => !p.text && swapped(p)).map((p) => p.options[p.at]).filter((s) => s.endsWith(".")));
	}
	assert.equal(new Set(said).size, said.length);
});

test("funny texts survive odd ones", () => {
	const odd = ["", " ", "?", "...", "- a\n- b\n\n\n", "😀😀", "HEI KAIKKI!!! TULKAA SYÖMÄÄN!!!", '"', "minun", "Minun.", "{asia} {kissa:par}", "Söin kalaa. ".repeat(800)];
	for (const text of odd) for (const q of SETTINGS) tell({ ...q, text });
});

const drawn = (path, q) => JSON.parse(get(`/api/${path}?${new URLSearchParams(q)}`));

test("random words are of their class", () => {
	const classes = ["", "substantiivi", "adjektiivi", "verbi", "adverbi", "pronomini", "numeraali", "interjektio", "mies", "nainen", "sukunimi", "kunta"];
	for (const luokka of classes)
		for (const harvinaisia of ["", "1"]) {
			const got = drawn("sanoja", { luokka, harvinaisia, n: 20, siemen: 7 });
			const name = classes.indexOf(luokka) > 7;
			assert.equal(new Set(got.map((d) => d.word)).size, got.length, luokka);
			assert.ok(got.length === 20 || luokka === "numeraali" || luokka === "pronomini", `${luokka}: ${got.length}`);
			for (const { word, page } of got) {
				assert.equal(page, !name);
				assert.match(word, name ? /^\p{Lu}/u : /^\p{Ll}/u);
				if (luokka === "verbi") assert.match(word, /[aä]$/);
			}
		}
	assert.equal(drawn("sanoja", { n: 1 }).length, 1);
	assert.equal(drawn("sanoja", { n: 1000 }).length, 50);
	assert.equal(drawn("sanoja", { n: "x", siemen: "x", luokka: "x" }).length, 5);
	assert.notDeepEqual(drawn("sanoja", { siemen: 1 }), drawn("sanoja", { siemen: 2 }));
});

test("random sentences are whole and rarely alike", () => {
	const lengths = { lyhyt: [3, 5], keski: [6, 8], pitkä: [9, 16], "": [3, 16] };
	for (const [pituus, [least, most]] of Object.entries(lengths)) {
		const all = seeds(300).map((siemen) => drawn("lause", { pituus, siemen }));
		for (const parts of all) {
			const text = parts.map((p) => p.text).join("");
			assert.match(text, /^\p{Lu}[\p{L}' ,-]+[.!?]$/u);
			assert.doesNotMatch(text, / {2}| ,|^ /);
			const n = text.split(" ").length;
			assert.ok(n >= least && n <= most, text);
			const names = parts.filter((p) => !p.lemma && /^\p{Lu}\p{Ll}+$/u.test(p.text)).map((p) => p.text);
			const typos = post("spell", { text }).filter((i) => i.kind === "typo").map((i) => text.slice(i.start, i.end));
			assert.deepEqual(typos.filter((t) => !names.includes(t)), [], text);
		}
		const texts = all.map((parts) => parts.map((p) => p.text).join(""));
		assert.equal(new Set(texts).size, texts.length);
		const shapes = all.map((parts) => parts.map((p) => (p.lemma ? "_" : p.text)).join(""));
		assert.ok(new Set(shapes).size > 0.7 * shapes.length, `${new Set(shapes).size} shapes`);
	}
});

test("a streak is days in a row", () => {
	const kept = new Map();
	const localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
	const page = { localStorage, document: { querySelector: () => null }, addEventListener() {}, console };
	runInNewContext(readFileSync(new URL("../sana/web/js/streak.js", import.meta.url), "utf8"), page);
	const { streak } = page;
	const run = (days, now) => ({ ...streak.run(days, now) });
	assert.deepEqual(run([], 9), { now: 0, best: 0, all: 0 });
	assert.deepEqual(run([1, 2, 3, 7, 8], 9), { now: 2, best: 3, all: 5 });
	assert.deepEqual(run([1, 2, 3, 7, 8, 9], 9), { now: 3, best: 3, all: 6 });
	assert.deepEqual(run([1, 2, 3], 9), { now: 0, best: 3, all: 3 });
	assert.deepEqual([streak.add(5), streak.add(4), streak.add(5), [...streak.played()]], [true, true, false, [4, 5]]);
	const left = streak.left(streak.today());
	assert.ok(left > 0 && left <= 25 * 3_600_000);
	streak.forget();
	assert.equal(streak.played().length, 0);
});

const PAGES = readdirSync(new URL("site/_/page/", DIST)).filter((n) => !/\./.test(n));
const page = (name) => read(`site/_/page/${name}`).toString();

/** slotsOf reads what the page of a word has of its own. */
function slotsOf(word) {
	const { packs } = JSON.parse(read("shell.json"));
	const shard = Buffer.from(word).reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5) % packs;
	const pack = read(`site/_/w/${shard}`);
	const start = pack.indexOf("\n") + 1;
	const [at, n] = JSON.parse(pack.subarray(0, start))[word];
	return gunzipSync(pack.subarray(start + at, start + at + n)).toString().split("\0");
}

test("pages use only files that exist", () => {
	const shell = JSON.parse(read("shell.json"));
	const all = [...PAGES.map(page), shell.word.parts.join(""), shell.missing, ...Object.values(shell.account).map((a) => a.parts.join("")), get("/s?q=kisss")];
	for (const p of all) {
		assert.doesNotMatch(p, /<style>|\{[a-z.]+\}/i);
		for (const [path] of p.matchAll(/\/a\/[0-9a-f]{8}\/[\w.-]+/g)) {
			const inner = read(`site${path}`).toString().matchAll(/\/a\/[0-9a-f]{8}\/[\w.-]+/g);
			for (const [x] of inner) read(`site${x}`);
		}
	}
});

test("account pages are cut at their slots", () => {
	const { account } = JSON.parse(read("shell.json"));
	const slots = Object.fromEntries(Object.entries(account).map(([k, a]) => [k, a.slots]));
	assert.deepEqual(slots, { signIn: "ne", code: "ne", ownFree: "neuu", ownPlus: "neuud" });
	for (const a of Object.values(account)) assert.equal(a.parts.length, a.slots.length + 1);
});

test("links have a preview", () => {
	const { word } = JSON.parse(read("shell.json"));
	const og = (html) => Object.fromEntries([...html.matchAll(/<meta property="og:(\w+)" content="(.*?)">/g)].map((m) => [m[1], m[2]]));
	const slots = { t: "talo", d: "talo: rakennus", w: "talo", p: "/w/talo", q: "", m: "MAIN" };
	const html = word.parts.reduce((all, part, i) => all + slots[word.slots[i - 1]] + part);
	const all = { talo: og(html), aaropus: og(page("etusivu")), Pähkinä: og(page("pahkina")), "Esimerkit ja sanonnat": og(page("esimerkit")) };
	for (const [title, tags] of Object.entries(all)) {
		assert.equal(tags.title, title);
		assert.ok(tags.description && tags.url.startsWith("https://"));
		assert.equal(read(`site${new URL(tags.image).pathname}`).subarray(1, 4).toString(), "PNG");
	}
	assert.equal(all.talo.url, "https://s.aapelix.dev/w/talo");
	assert.match(html, /itemtype="https:\/\/schema.org\/DefinedTerm">MAIN<meta itemprop="name" content="talo">/);
	for (const p of [page("omat"), get("/s?q=kisss")]) assert.deepEqual(og(p), {});
});

test("links point to one meaning or form", () => {
	const m = slotsOf("varjo")[3];
	const slots = { t: "varjo", d: "", w: "varjo", p: "/w/varjo", q: "", m };
	const codes = [...m.matchAll(/<li(?: data-sub)? id="m-([0-9a-f]{4})">/g)].map((x) => x[1]);
	assert.equal(codes.length, 4);
	assert.equal(new Set(codes).size, 4);
	const last = toMeaning(slots, codes[3]);
	assert.match(last.d, /^varjo: suora tai välillinen vaikutus/);
	assert.equal(last.q, `?merkitys=${codes[3]}`);
	assert.ok(last.m.includes(`id="m-${codes[3]}" class="linked"`));
	for (const code of [null, "", "0000", "x", `${codes[0]}"`]) assert.equal(toMeaning(slots, code), slots);

	const form = toForm(slots, "varjossa", get("/api/form/varjo/varjossa"));
	assert.equal(form.t, "varjossa – varjo");
	assert.equal(form.d, "varjo + ssa – inessiivi: missä?");
	assert.ok(form.m.includes("</header><section><h2>varjossa</h2>"));
	assert.equal(toForm(slots, "talossa", get("/api/form/varjo/talossa")), slots);
	const long = `<li id="m-abcd"><p><span itemprop="description">${"sana &amp; ".repeat(40)}</span>`;
	assert.match(toMeaning({ ...slots, m: long }, "abcd").d, /^varjo: (sana &amp; )+sana( &amp;)?…$/);
});

test("words have a page and are listed", () => {
	for (const word of ["kissa", "päivä", "häät"]) {
		const [description, name, , main] = slotsOf(word);
		assert.ok(description.startsWith(`${word}: `) && name === word && main.includes(`<h1>${word}</h1>`) && main.includes("Taivutus"));
		if (word === "kissa") {
			assert.match(main, /href="#aikajana".*id="aikajana".*id="alkupera"/s);
			assert.match(main, /id="aikajana".*alku.*Lainattu.*1609.*Varhaisin tieto.*1870.*<b>kissaansa<\/b>.*nyt/s);
		}
	}
	const [path] = page("sanat").match(/\/a\/[0-9a-f]+\/sanat-k\.txt/);
	assert.match(read(`site${path}`).toString(), /\nkissa\t2\t/);
	assert.match(page("tilastot"), /saippuakauppias/);
	assert.match(read("site/_/page/sitemap-0.xml").toString(), /<loc>https:\/\/s\.aapelix\.dev\/w\//);
});

test("errors are reported by mail", async () => {
	const mails = [];
	let [free, left] = [true, 1];
	const env = {
		MAIL_FROM: "from@site.invalid",
		MAIL_TO: "to@site.invalid",
		REPORTS: { limit: async () => ({ success: free }) },
		BUDGET: { idFromName: (name) => name, get: () => ({ change: async () => (left-- > 0 ? 1 : null) }) },
		EMAIL: { send: async (m) => mails.push(m) }
	};
	const send = async (body, headers = { Origin: "https://site.invalid" }) =>
		(await report(new Request("https://site.invalid/api/virhe", { method: "POST", headers, body: JSON.stringify(body) }), env)).status;
	const good = { word: "yö", form: "öitä", text: " Väärä\r\nmuoto\u0000 " };
	assert.equal(await send(good, {}), 403);
	for (const x of [null, {}, { ...good, text: " \n" }, { ...good, text: "a".repeat(2001) }, { ...good, word: "a\nBcc: b" }, { ...good, form: 1 }]) assert.equal(await send(x), 400);
	assert.equal(mails.length, 0);
	assert.equal(await send(good), 200);
	assert.deepEqual([mails[0].to, mails[0].subject], ["to@site.invalid", "Virhe sanassa yö"]);
	assert.equal(mails[0].text, "https://site.invalid/w/y%C3%B6?muoto=%C3%B6it%C3%A4\n\nVäärä\nmuoto\n");
	assert.equal(await send(good), 429);
	[free, left] = [false, 1];
	assert.equal(await send(good), 429);
	assert.equal(mails.length, 1);
	assert.ok(JSON.parse(read("shell.json")).word.parts.at(-1).includes('id="report"'));
});

test("every day has a game that can be won", () => {
	const { days } = JSON.parse(read("shell.json"));
	const games = Array.from({ length: days }, (_, i) => JSON.parse(read(`site/_/game/${i}`)));
	const sorted = (s) => [...s].sort().join("");
	const ways = {
		guess: ({ word }) => assert.match(word, /^[a-zåäö]{4,8}$/),
		hive({ word, words, rare = [] }) {
			assert.equal(new Set(word).size, 7);
			assert.ok(words.length >= 12 && words.some((w) => new Set(w).size === 7));
			for (const w of [...words, ...rare]) assert.ok(w.length >= 4 && w.includes(word[0]) && [...w].every((c) => word.includes(c)), w);
		},
		rounds({ title, rounds }) {
			assert.ok(rounds.length >= 3, title);
			for (const { ask, note, options, tiles, answers } of rounds) {
				assert.ok((ask || note) && answers.length && answers.every(Boolean), title);
				if (options) assert.ok(new Set(options).size === 4 && options.includes(answers[0]), ask);
				if (tiles) assert.ok(answers.every((a) => sorted(tiles.join("")) === sorted(a.replaceAll(" ", ""))), answers[0]);
				if (title === "Muuta potentiaaliin") assert.ok(answers.every((a) => a !== ask && /n[eu]|ll[eu]|rr[eu]|ss[eu]|liene/.test(a)), answers[0]);
			}
		}
	};
	games.forEach((g) => ways[g.way](g));
	assert.equal(new Set(games.map((g) => g.title)).size, 11);
	games.forEach((g, i) => assert.notEqual(g.title, games[(i + 1) % days].title));
});
