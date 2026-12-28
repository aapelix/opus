/**
 * Tests the built engine and site with the real data, after make dist. SAVE=1
 * saves the engine's answers as the right ones, in answers.txt.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import { toForm, toMeaning, type Slots } from "../cloudflare/site/link.ts";
import type { Shell } from "../sana/src/shell.ts";
import type { Sent } from "../sana/src/game/game.ts";
import { handle } from "./src/answer.ts";
import { App } from "./src/app.ts";
import type { Part } from "./src/random.ts";
import { edits, type Kind } from "./src/edit.ts";
import type { Found } from "./src/editor.ts";
import type { Hint } from "./src/hints.ts";
import { proof } from "./src/proof.ts";
import type { Issue } from "./src/spell.ts";
import { hash as fnv } from "./src/text.ts";
import { marks, suggest, type Mark } from "./src/thesaurus.ts";

// Its types are those of the workers, which can't be mixed with Bun's.
const { report } = await import(new URL("../cloudflare/site/report.ts", import.meta.url).href);
const DIST = new URL("../dist/", import.meta.url);
const ANSWERS = new URL("answers.txt", import.meta.url);
const HEADERS = ["content-type", "cache-control", "cloudflare-cdn-cache-control", "location", "x-content-type-options"];

interface Answer {
	status: number;
	headers: Headers;
	body: string;
}

const read = (name: string) => readFileSync(new URL(name, DIST));
const readJson = (name: string) => JSON.parse(read(name).toString());

let reads = 0;
const app = await App.open(readJson("data.json"), async (name) => {
	reads++;
	return Bun.file(new URL(`engine/${name}`, DIST)).arrayBuffer();
});

async function ask(method: string, path: string, body?: string): Promise<Answer> {
	const res = await handle(app, method, path, body);
	return { status: res.status, headers: res.headers, body: await res.text() };
}

const get = async (path: string) => (await ask("GET", path)).body;
const post = async (name: string, body: unknown) => JSON.parse((await ask("POST", `/api/${name}`, JSON.stringify(body))).body);

async function sentences(): Promise<string[]> {
	const pages = await Promise.all([1, 90, 900, 4000, 9000, 14000].map((n) => get(`/esimerkit?sivu=${n}`)));
	const texts = pages.flatMap((p) => [...p.matchAll(/<p class="text">(.*?)<\/p>/g)].map((m) => m[1]));
	return texts.map((t) => t.replace(/<.*?>/g, "").replaceAll("&#34;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&"));
}

type Ask = [method: string, path: string, body?: string];

function* asks(lines: string[]): Generator<Ask> {
	const words = "|kala|kala*|\"pitkin matkaa\"|\"ja on\"|\"ei se, joka\"|a*|ja|kis* kas*|syödä leipää|\"kuin kala\" vesi|xyzzy|\"-\"|k* s* t* p* v* m* h* a*|<b>&'";
	for (const q of words.split("|"))
		for (const lahde of ["", "kirjat", "sananlaskut"])
			for (const jarj of ["", "aakkoset", "lyhyin", "pisin", "uusin", "vanhin"])
				for (const sivu of ["", "40"]) yield ["GET", `/esimerkit?${new URLSearchParams({ q, lahde, jarj, sivu })}`];
	for (const w of ["", "ka", "kissan", "kisss", "kalamaljakko", "ei", "xqzw", "Kuusi", "talossanikin", ...lines.map((l) => l.split(" ").at(-1)!)]) {
		const q = encodeURIComponent(w);
		yield ["GET", `/s?q=${q}`];
		yield ["GET", `/api/suggest?q=${encodeURIComponent(w.slice(0, 4))}`];
		if (/^\p{L}+$/u.test(w)) yield ["GET", `/api/form/kissa/${q}`];
	}
	for (const [i, text] of lines.entries()) {
		const typos = text.replace(/(\p{L}{3})(\p{L})/gu, (all, a: string, b: string, at: number) => (at % 5 ? all : a + b + b));
		for (const [path, body] of [
			["spell", { text: typos }],
			["funny", { text, seed: i, seen: [i, 2 * i], amount: (i % 7) - 3, tone: (i % 5) - 2, rude: (i % 3) - 1 }],
		] as const)
			yield ["POST", `/api/${path}`, JSON.stringify(body)];
	}
	for (const body of ["", "{", "[]", '{"text":1}', '{"text":"a","x":2}', '{"text":"\\ud800"}', JSON.stringify({ text: "ä".repeat(10_001) })])
		yield ["POST", "/api/funny", body];
	yield ["GET", "/api/nothing"];
}

/** hash leaves out what surrounds the content of a page. */
function hash({ status, headers, body }: Answer): string {
	const shown = [status, ...HEADERS.map((h) => headers.get(h)), body.slice(Math.max(body.indexOf("<main"), 0)).replace(/<footer class="foot">.*?<\/footer>/s, "")].join("\n");
	return createHash("sha256").update(shown).digest("hex").slice(0, 8);
}

test("the engine answers as before", async () => {
	const all: Record<string, string> = {};
	const before = Object.fromEntries((existsSync(ANSWERS) ? readFileSync(ANSWERS, "utf8") : "").split("\n").map((l) => l.split(": ")));
	const differ: string[] = [];
	for (const a of asks(await sentences())) {
		const path = a[1].split("?")[0].replace(/(form)\/.*/, "$1");
		const got = hash(await ask(...a));
		const at = (all[path] ??= "").length;
		if (before[path]?.slice(at, at + 8) !== got) differ.push(a.join(" ").slice(0, 200));
		all[path] += got;
	}
	if (process.env.SAVE) return writeFileSync(ANSWERS, Object.entries(all).map((x) => `${x.join(": ")}\n`).join(""));
	assert.equal(differ.length, 0, `${differ.length} differ:\n${differ.slice(0, 20).join("\n")}`);
});

test("text is escaped", async () => {
	for (const p of ["/s?q=", "/esimerkit?q=", "/api/suggest?q="]) assert.doesNotMatch(await get(`${p}%22%3E%3Cimg+src%3Dx%3E`), /<img src=x>/);
});

test("long text is refused", async () => {
	const long = "ä".repeat(10_000);
	for (const [text, want] of [[long, 200], [`a${long}`, 413], ["a".repeat(1 << 20), 413]] as const)
		for (const path of ["spell", "funny"]) assert.equal((await ask("POST", `/api/${path}`, JSON.stringify({ text }))).status, want);
});

test("the translator is told of idioms and slang", async () => {
	const phrases = async (text: string) => (await post("hints", { text })).map((h: Hint) => h.phrase);
	assert.deepEqual(await phrases("Hän heitti veivinsä eilen. Tulen dösällä himaan!"), ["heittää veivinsä", "dösä", "hima"]);
	assert.deepEqual(await phrases("Älä vedä hernettä nenään, se oli vain vitsi."), ["vetää herne nenään"]);
	assert.deepEqual(await phrases("Söin aamulla puuroa."), []);
	assert.deepEqual(await phrases(""), []);
});

test("common words are suggested first", async () => {
	for (const [q, want] of Object.entries({ ka: "kala", kissa: "kissa", KOIR: "koira", kan: "kana" })) assert.match(await get(`/api/suggest?q=${q}`), new RegExp(`>${want}<`));
	for (const q of ["", "k", "xqzw"]) assert.equal(await get(`/api/suggest?q=${q}`), "");
});

test("phrases match whole words", async () => {
	const lines = await sentences();
	const phrase = lines.find((l) => /^\p{L}+ \p{L}+ /u.test(l))!.split(" ").slice(0, 2).join(" ");
	const found = (await get(`/esimerkit?q=${encodeURIComponent(`"${phrase}"`)}`)).replace(/<.*?>/g, "");
	assert.ok(found.includes(phrase));
});

test("wide searches read little", async () => {
	for (const q of ["k*", "k* s* t* p* v* m* h* a*"]) {
		const before = reads;
		assert.match(await get(`/esimerkit?q=${encodeURIComponent(q)}`), /tulosta/);
		assert.ok(reads - before < 100, `${q}: ${reads - before}`);
	}
});

test("words are found by their forms", async () => {
	for (const pair of "veljen veli|neljännen neljäs|lunta lumi|vuonna vuosi|tiennyt tietää|ruuan ruoka|kyseessä kyse|eivät ei|eivätkä eikä|talvisodan talvisota|eduskuntavaaleissa eduskuntavaalit|kaksivuotiaan kaksivuotias|jossain jokin|analyysia analyysi".split("|")) {
		const [form, lemma] = pair.split(" ");
		assert.match(await get(`/s?q=${encodeURIComponent(form)}`), new RegExp(`/${encodeURIComponent(lemma)}["#?]|/${lemma}["#?]`), pair);
	}
});

test("typos are understood", async () => {
	for (const pair of "kisssa kissa|aiti äiti|paiva päivä|koiar koira|yo yö|kouul koulu".split("|")) {
		const [typo, meant] = pair.split(" ");
		const [, first] = (await get(`/s?q=${typo}`)).match(/class="hits"><li><a href="[^"]*"><b>(.*?)</)!;
		assert.equal(first, meant);
	}
});

test("forms are explained", async () => {
	const sums = async (lemma: string, form: string) => {
		const page = await get(`/api/form/${encodeURIComponent(lemma)}/${encodeURIComponent(form)}`);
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
		const got = await sums(lemma, form);
		assert.ok(got.includes(sum.join(" ")), `${form}: ${got}`);
		assert.match(await get(`/s?q=${encodeURIComponent(form)}`), new RegExp(`/w/${encodeURIComponent(lemma)}\\?muoto=`), form);
	}
	assert.deepEqual(await sums("liu'uttaa", "liu'uttaisin"), ["liu'uttaa + isi + n".replace("'", "&#39;")]);
	assert.match((await get("/s?q=sin%C3%A4kink%C3%B6")).replace(/<.*?>/g, " "), /sinä +muoto.* se +muoto/);
	assert.match(await get("/api/form/puhua/puhuu"), /<dt>puhuu<\/dt><dd>hän, preesens</);
	assert.match((await get("/s?q=kalamaljakossanikin")).replace(/<.*?>/g, ""), /kala \+ maljakko \+ ssa \+ ni \+ kin/);
	for (const form of ["talo", "Talo", "kissan", "talosanikin"]) assert.equal(await get(`/api/form/talo/${form}`), "");
});

/** hired runs the worker of a page with the built files, and gives what asks it. */
async function hired<Ask, Told>(name: string): Promise<(ask: Ask) => Promise<Told>> {
	const [, script, files] = page(name).match(/data-worker="\/(.*?)" data-files="(.*?)"/)!;
	let answered = (_: Told) => {};
	const worker: Record<string, any> = {
		TextEncoder, TextDecoder, TransformStream, DecompressionStream, Response, console,
		fetch: async (path: string) => new Response(read(`site${path}`)),
		postMessage: (m: any) => m.loaded || answered(m),
	};
	runInNewContext(read(`site/${script}`).toString(), worker);
	await worker.onmessage({ data: { files: files.split(" ") } });
	return (data) =>
		new Promise((done) => {
			answered = done;
			worker.onmessage({ data });
		});
}

test("the browser proofreads as the engine does", async () => {
	const check = await hired<string, { issues: Issue[] }>("oikoluku");
	const lines = await sentences();
	const typos = lines.map((l) => l.replace(/(\p{L}{3})(\p{L})/gu, "$2$1"));
	for (const text of ["", "😀 Menin kauppan.", "Paiva oli kaunis helsingissä ja ja.", ...lines, ...typos, lines.join("\n").slice(0, 10_000)]) {
		assert.equal(JSON.stringify((await check(text)).issues), JSON.stringify(proof(app.ix, app.words, text)), text);
	}
});

test("the browser finds what else could be said", async () => {
	const look = await hired<{ text: string; at?: number }, { marks: Mark[]; found?: Found }>("muokkaus");
	const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
	const lines = await sentences();
	const text = lines.join("\n").slice(0, 10_000);
	for (const t of [text, ...lines]) assert.deepEqual(plain((await look({ text: t })).marks), marks(app, t));
	for (const [i, line] of lines.entries()) {
		const at = line.search(/ \p{L}/u) + 1;
		const { sentence, word } = (await look({ text: `Alku. ${line}`, at: at + 6 })).found!;
		const said = `Alku. ${line}`.slice(sentence.start, sentence.end);
		const { start, end, ...found } = word!;
		assert.deepEqual(plain(found), suggest(app, said, `Alku. ${line}`.slice(start, end)), lines[i]);
	}
	const { sentence, word } = (await look({ text: "Moi! Hän tulee kotiin. Minä en.", at: 10 })).found!;
	assert.deepEqual([sentence.start, sentence.end, word!.start, word!.end], [5, 22, 9, 14]);
	const kinds = Object.fromEntries(sentence.edits.map((e) => [e.kind, e.texts]));
	assert.ok(kinds.doubt.includes("Hän saattaa tulla kotiin."));
	delete kinds.doubt;
	assert.deepEqual(plain(kinds), {
		potential: ["Hän tullee kotiin."],
		question: ["Tuleeko hän kotiin?"],
		past: ["Hän tuli kotiin."],
		conditional: ["Hän tulisi kotiin."],
	});
	assert.equal((await look({ text: " \n", at: 1 })).found, undefined);
});

test("sentences are said otherwise", () => {
	const cases: [string, Partial<Record<Kind, string>>][] = [
		["Suomessa sataa.", { doubt: "Suomessa saattaa sataa.", question: "Sataako Suomessa?", past: "Suomessa satoi.", conditional: "Suomessa sataisi." }],
		["Hän ei tullut.", { doubt: "Hän ei ehkä tullut.", potential: "Hän ei liene tullut.", question: "Eikö hän tullut?", present: "Hän ei tule." }],
		["Tulen, kun kutsut.", { past: "Tulin, kun kutsuit.", conditional: "Tulisin, kun kutsuisit." }],
		["Sanoin sen, koska olen vihainen.", { potential: "Lienen sanonut sen, koska olen vihainen.", present: "Sanon sen, koska olen vihainen." }],
		["He tulevat ehkä huomenna.", { sure: "He tulevat huomenna.", potential: "He tullevat huomenna.", past: undefined }],
		["Hän saattaa olla sairas.", { sure: "Hän on sairas.", doubt: undefined, potential: "Hän lienee sairas." }],
		["Tuleeko hän?", { question: undefined, doubt: undefined, past: "Tuliko hän?" }],
		["Nyt vie hän rengin.", { doubt: undefined, question: undefined, past: "Nyt vei hän rengin." }],
		["Hän söi leipää ja joi maitoa.", { doubt: undefined, present: "Hän syö leipää ja juo maitoa." }],
	];
	for (const [text, want] of cases) {
		const got = new Map(edits(app.ix, app.words, text).map((e) => [e.kind, e.texts[0]]));
		for (const [kind, s] of Object.entries(want)) assert.equal(got.get(kind as Kind), s, `${text} ${kind}`);
	}
	for (const text of ["", "Älä tule.", "Ehkä.", "Kissan häntä", '"Tulen", hän sanoi.', "Hän söi (ja joi)."]) assert.deepEqual(edits(app.ix, app.words, text), [], text);
});

test("analytics doesn't see private texts", () => {
	for (const name of ["oikoluku", "muokkaus"]) assert.match(page(name), /<section class="[^"]*ph-no-capture/);
});

test("spelling", async () => {
	const check = async (text: string) => new Map((await post("spell", { text })).map((i: Issue) => [text.slice(i.start, i.end), i])) as Map<string, Issue>;
	for (const [text, word, fix] of [
		["😀 Menin kauppan.", "kauppan", "kaupan"],
		["Paiva oli kaunis.", "Paiva", "Päivä"],
		["Se on jarjestelma.", "jarjestelma", "järjestelmä"],
		["Ksisa söi.", "Ksisa", "Kissa"],
		["Olen väsyny.", "väsyny", "väsynyt"],
		["Kirjasotojärjestelmä kaatui.", "Kirjasotojärjestelmä", "Kirjastojärjestelmä"],
		["Tämä on kirjotus.", "kirjotus", "kirjoitus"]
	])
		assert.equal((await check(text)).get(word)?.fixes[0], fix, text);
	assert.equal((await check("Söin ja ja join.")).get(" ja")!.kind, "repeat");
	for (const name of ["Helsingissä", "Turussa", "Espoossakin", "Yhdysvalloissa", "Valko-Venäjälle", "Berliini", "Liisan"]) {
		const small = name.toLowerCase();
		assert.deepEqual((await check(`Se on ${small}.`)).get(small), { start: 6, end: 6 + name.length, kind: "case", fixes: [name] });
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
		assert.deepEqual([...(await check(text)).keys()], []);
});

test("grammar", () => {
	/** mended puts the first fix of each issue but typos in its place. */
	const mended = (text: string) =>
		proof(app.ix, app.words, text)
			.filter((i) => i.kind !== "typo" && i.fixes.length)
			.reduceRight((s, i) => s.slice(0, i.start) + i.fixes[0] + s.slice(i.end), text);
	for (const [text, want] of [
		["tulin kotiin. söin leipää", "Tulin kotiin. Söin leipää."],
		["Tiedän että hän tulee.", "Tiedän, että hän tulee."],
		["Kissa joka istui matolla söi hiiren.", "Kissa, joka istui matolla söi hiiren."],
		["Kun tulin kotiin hän nukkui.", "Kun tulin kotiin, hän nukkui."],
		["Pesin auton mutta se on likainen.", "Pesin auton, mutta se on likainen."],
		["Se on suurempi, kuin talo.", "Se on suurempi kuin talo."],
		["Ostin maitoa, leipää, ja juustoa.", "Ostin maitoa, leipää ja juustoa."],
		["Minä menee kotiin ja he tulee mukaan.", "Minä menen kotiin ja he tulevat mukaan."],
		["Lapset meni kotiin.", "Lapset menivät kotiin."],
		["He ei tule. En menen. He eivät tullut.", "He eivät tule. En mene. He eivät tulleet."],
		["Näin kolme kissat.", "Näin kolme kissaa."],
		["Hänen isä tuli. Minun mielestä se on hyvä.", "Hänen isänsä tuli. Minun mielestäni se on hyvä."],
		["Ostin jää kaapin ja sohva pöydän.", "Ostin jääkaapin ja sohvapöydän."],
		["Itseasiassa kokoajan sataa.", "Itse asiassa koko ajan sataa."],
		["Tavataan Maanantaina klo 18:30.", "Tavataan maanantaina klo 18.30."],
		["Puhun Englantia. Olen Suomalainen.", "Puhun englantia. Olen suomalainen."],
		["Tuletko huomenna.", "Tuletko huomenna?"],
		["Hän on 5 vuotias. EUn maat, talot jne ovat täällä.", "Hän on 5-vuotias. EU:n maat, talot jne. ovat täällä."],
		["Se maksaa 5€ ,mutta sataa.Tulin  kotiin..", "Se maksaa 5 €, mutta sataa. Tulin kotiin."],
	])
		assert.equal(mended(text), want);
	for (const text of [
		"moi",
		"- maito\n- leipä",
		"Terveisin\nMatti Virtanen\npuh. 040-1234567",
		"Rakas päiväkirja\n\nTänään satoi.",
		'Hän sanoi: "Tule tänne!" ja lähti. "Tuletko?" hän kysyi.',
		"Ks. s. 10–20, esim. 5. luku. O'Brien on täällä. Sivu example.com on hyvä.",
		"Liisa ja minä menemme. Sinä päivänä satoi. Hän käy siellä joka päivä.",
		"Soita heti kun ehdit, tai vain jos sataa. Se on niin, että en tiedä.",
		"Kello kaksi mies lähti. Minun täytyy mennä. Hänen uusi autonsa on punainen.",
		"Ovet on suljettu. Kirjat pitää palauttaa. Meidän talo on iso. Kosket ovat vapaina.",
		"Suurin osa kilpailuista peruttiin. Se ei ole musta vaan valkoinen. Hei... mitä nyt?",
		"Suomen Pankki sijaitsee Helsingissä. Asun Suomessa, ja puhun suomea.",
	])
		assert.equal(mended(text), text);
});

test("good texts have few issues", async () => {
	// The rest are sayings and dialect, which are written in their own way. Quotes are cut in two, and old books have wide spaces.
	const lines = (await sentences()).filter((l) => /^\p{Lu}.*[.!?]$/u.test(l));
	const found = lines.flatMap((l) => proof(app.ix, app.words, l).filter((i) => !["typo", "case", "pair", "space"].includes(i.kind)));
	assert.ok(found.length < 0.05 * lines.length, `${found.length} in ${lines.length}`);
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

interface Piece {
	text: string;
	options: string[];
	at: number;
}

interface Settings {
	text: string;
	seed?: number;
	seen?: number[];
	amount?: number;
	tone?: number;
	rude?: number;
}

const swapped = (p: Piece) => p.at < p.options.length;

async function tell(q: Settings) {
	const told: { pieces: Piece[]; told: number[] } = await post("funny", q);
	return { ...told, text: told.pieces.map((p) => (swapped(p) ? p.options[p.at] : p.text)).join("") };
}
/** reworded gives a funny text in lower case, without what was added to it. */
const reworded = async (text: string, seed: number) =>
	(await tell({ text, seed })).pieces.filter((p) => p.text).map((p) => (swapped(p) ? p.options[p.at] : p.text)).join("").replace(/ +/g, " ").replace(/ $/, "").toLowerCase();
const seeds = (n: number) => Array.from({ length: n }, (_, seed) => seed);

test("funny texts keep the facts", async () => {
	for (const q of SETTINGS)
		for (const text of TEXTS)
			for (const seed of seeds(20)) {
				const got = (await tell({ ...q, text, seed })).text;
				const facts = [...text.matchAll(/\d[\d.,: ]*\d|\d|Helsinki|Suomessa|Villen|perjantaina|tiistaina/g)];
				for (const [fact] of facts) assert.ok(got.includes(fact), `lost ${fact}: ${got}`);
				assert.doesNotMatch(got, /[{}|]| {2}/);
			}
});

test("funny texts joke about death too", async () => {
	for (const q of SETTINGS) {
		const ways = new Set();
		for (const seed of seeds(60))
			for (const p of (await tell({ ...q, text: "Vaimoni kuoli.", seed })).pieces.filter((p) => /kuol|vaimo/i.test(p.text))) {
				assert.ok(swapped(p), `left ${p.text} alone`);
				if (/kuol/i.test(p.text)) ways.add(p.options[p.at]);
			}
		assert.ok(ways.size >= 15);
	}
});

test("funny texts keep the grammar", async () => {
	for (const [text, has] of [
		["Mieheni kuoli syöpään.", / syövän takia/],
		["Ukki kuoli kirjastoon.", /ss[aä]\.$/],
		["Anna ja Pekka menivät naimisiin.", /anna ja pekka menivät naimisiin/],
		["Otin yhteyttä pankkiin.", /otin yhteyttä/],
		["Kun söin, en jaksanut lukea.", /en jaksanut /],
		["Olen pahoillani.", /pahoillani\.$/],
		["Kävin uudessa kaupassa.", /ss[aä]\.$/],
		["Hän on suurin.", /on suurin\.$/],
		["Äiti ja isä haluavat laulaa.", /[aä]n?\.$/]
	] as const)
		for (const seed of seeds(40)) assert.match(await reworded(text, seed), has);
	for (const [text, hasNot] of [
		["Kuori ne ja leikkaa.", /(ii|uu|ee|aa|ää)\.$/],
		["Meidän tulee tehdä se.", /kipittää|lampsii|pölähtää|tupsahtaa/],
		["Koirat eivät syö.", /pupeltaa|maiskuttaa|ahmii|nauttii/],
		["Neuvon sinua.", /sanan/],
		["Poliisi ajaa varasta takaa.", /köröttää|kruisailee/],
		["Mitä enemmän syön, sitä enemmän nukun.", /^mitä (ihmettä|kummaa)/]
	] as const)
		for (const seed of seeds(40)) assert.doesNotMatch(await reworded(text, seed), hasNot);
});

test("funny texts change most of what they can", async () => {
	const text = TEXTS[0];
	const count = (s: string) => s.match(/\p{Alphabetic}+/gu)?.length ?? 0;
	for (const seed of seeds(40)) {
		const same = (await tell({ text, seed })).pieces.filter((p) => !swapped(p)).map((p) => p.text);
		assert.ok(count(same.join(" ")) < 0.4 * count(text), same.join(""));
	}
});

test("the settings of funny texts matter", async () => {
	type Style = Omit<Settings, "text">;
	const all = (q: Style) => Promise.all(seeds(60).map((seed) => tell({ ...q, text: TEXTS[0], seed })));
	const words = async (q: Style) => (await all(q)).map((t) => t.text.toLowerCase()).join(" ");
	const counts = await Promise.all([-2, -1, 0, 1, 2].map(async (amount) => (await all({ amount })).flatMap((t) => t.pieces.filter(swapped)).length));
	counts.slice(1).forEach((n, i) => assert.ok(n > counts[i], counts.join(" ")));
	const swearing = /pers[ei]|paska|helvet|perkele|saatana/;
	assert.doesNotMatch(await words({ amount: 2, rude: -1 }), swearing);
	assert.match(await words({ amount: 2, rude: 1 }), swearing);
	const [casual, grand] = [await words({ tone: -2 }), await words({ tone: 2 })];
	assert.match(casual, /himaan/);
	assert.doesNotMatch(casual, /kotilieden/);
	assert.match(grand, /kotilieden/);
	assert.doesNotMatch(grand, /himaan/);
});

test("funny texts repeat only when asked", async () => {
	const q = { text: TEXTS[0], seed: 42 };
	assert.deepEqual(await tell(q), await tell(q));
	const said: string[] = [];
	let seen: number[] = [];
	for (const seed of seeds(10)) {
		const { told, pieces } = await tell({ ...q, seed, seen });
		seen = [...told, ...seen];
		said.push(...pieces.filter((p) => !p.text && swapped(p)).map((p) => p.options[p.at]).filter((s) => s.endsWith(".")));
	}
	assert.equal(new Set(said).size, said.length);
});

test("funny texts survive odd ones", async () => {
	const odd = ["", " ", "?", "...", "- a\n- b\n\n\n", "😀😀", "HEI KAIKKI!!! TULKAA SYÖMÄÄN!!!", '"', "minun", "Minun.", "{asia} {kissa:par}", "Söin kalaa. ".repeat(800)];
	for (const text of odd) for (const q of SETTINGS) await tell({ ...q, text });
});

const drawn = async <T>(path: string, q: Record<string, unknown>): Promise<T[]> => JSON.parse(await get(`/api/${path}?${new URLSearchParams(q as Record<string, string>)}`));
const wordsDrawn = (q: Record<string, unknown>) => drawn<{ word: string; page: boolean }>("sanoja", q);

test("random words are of their class", async () => {
	const classes = ["", "substantiivi", "adjektiivi", "verbi", "adverbi", "pronomini", "numeraali", "interjektio", "mies", "nainen", "sukunimi", "kunta"];
	for (const luokka of classes)
		for (const harvinaisia of ["", "1"]) {
			const got = await wordsDrawn({ luokka, harvinaisia, n: 20, siemen: 7 });
			const name = classes.indexOf(luokka) > 7;
			assert.equal(new Set(got.map((d) => d.word)).size, got.length, luokka);
			assert.ok(got.length === 20 || luokka === "numeraali" || luokka === "pronomini", `${luokka}: ${got.length}`);
			for (const { word, page } of got) {
				assert.equal(page, !name);
				assert.match(word, name ? /^\p{Lu}/u : /^\p{Ll}/u);
				if (luokka === "verbi") assert.match(word, /[aä]$/);
			}
		}
	assert.equal((await wordsDrawn({ n: 1 })).length, 1);
	assert.equal((await wordsDrawn({ n: 1000 })).length, 50);
	assert.equal((await wordsDrawn({ n: "x", siemen: "x", luokka: "x" })).length, 5);
	assert.notDeepEqual(await wordsDrawn({ siemen: 1 }), await wordsDrawn({ siemen: 2 }));
});

test("random sentences are whole and rarely alike", async () => {
	const lengths = { lyhyt: [3, 5], keski: [6, 8], pitkä: [9, 16], "": [3, 16] };
	for (const [pituus, [least, most]] of Object.entries(lengths)) {
		const all = await Promise.all(seeds(300).map((siemen) => drawn<Part>("lause", { pituus, siemen })));
		for (const parts of all) {
			const text = parts.map((p) => p.text).join("");
			assert.match(text, /^\p{Lu}[\p{L}' ,-]+[.!?]$/u);
			assert.doesNotMatch(text, / {2}| ,|^ /);
			const n = text.split(" ").length;
			assert.ok(n >= least && n <= most, text);
			const names = parts.filter((p) => !p.lemma && /^\p{Lu}\p{Ll}+$/u.test(p.text)).map((p) => p.text);
			const issues: Issue[] = await post("spell", { text });
			const typos = issues.filter((i) => i.kind === "typo").map((i) => text.slice(i.start, i.end));
			assert.deepEqual(typos.filter((t) => !names.includes(t)), [], text);
		}
		const texts = all.map((parts) => parts.map((p) => p.text).join(""));
		assert.equal(new Set(texts).size, texts.length);
		const shapes = all.map((parts) => parts.map((p) => (p.lemma ? "_" : p.text)).join(""));
		assert.ok(new Set(shapes).size > 0.7 * shapes.length, `${new Set(shapes).size} shapes`);
	}
});

test("a streak is days in a row", async () => {
	const kept = new Map<string, string>();
	const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) };
	const browser: Record<string, any> = { localStorage, document: { querySelector: () => null }, window: { addEventListener() {} }, console };
	const { outputs } = await Bun.build({ entrypoints: [new URL("../sana/web/ts/streak.ts", import.meta.url).pathname], format: "iife" });
	runInNewContext(await outputs[0].text(), browser);
	const { streak } = browser;
	const run = (days: number[], now: number) => ({ ...streak.run(days, now) });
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
const page = (name: string): string => readJson("shell.json").pages[name];

/** slotsOf reads what the page of a word has of its own. */
function slotsOf(word: string): string[] {
	const pack = read(`site/_/w/${fnv(word) % readJson("shell.json").packs}`);
	const start = pack.indexOf("\n") + 1;
	const [at, n] = JSON.parse(pack.subarray(0, start).toString())[word];
	return gunzipSync(pack.subarray(start + at, start + at + n)).toString().split("\0");
}

test("pages use only files that exist", async () => {
	const shell = readJson("shell.json");
	const all = [...PAGES.map(page), shell.word.parts.join(""), shell.missing, ...Object.values<Shell>(shell.account).map((a) => a.parts.join("")), await get("/s?q=kisss")];
	for (const p of all) {
		assert.doesNotMatch(p, /\{[a-z.]+\}/i);
		assert.equal(p.split("<style>").length, 2);
		for (const [path] of p.matchAll(/\/a\/[0-9a-f]{8}\/[\w.-]+/g)) {
			const inner = read(`site${path}`).toString().matchAll(/\/a\/[0-9a-f]{8}\/[\w.-]+/g);
			for (const [x] of inner) read(`site${x}`);
		}
	}
});

test("account pages are cut at their slots", async () => {
	const { account } = readJson("shell.json");
	const slots = Object.fromEntries(Object.entries<Shell>(account).map(([k, a]) => [k, a.slots]));
	assert.deepEqual(slots, { signIn: "ne", code: "ne", ownFree: "neuu", ownPlus: "neuud" });
	for (const a of Object.values<Shell>(account)) assert.equal(a.parts.length, a.slots.length + 1);
});

test("every page tells its version", async () => {
	const shell = readJson("shell.json");
	const all = [...Object.values<string>(shell.pages), shell.word.parts.join(""), shell.missing, ...Object.values<Shell>(shell.account).map((a) => a.parts.join("")), await get("/s"), await get("/s?q=kisss"), await get("/esimerkit?q=kala")];
	const told = all.map((p) => p.match(/<a class="version" href="[^"]*\/commit\/([0-9a-f]{7,40})" aria-label="Versio (\1\+?)">\2<\/a>/)?.[2]);
	assert.ok(told[0]);
	assert.deepEqual([...new Set(told)], [told[0]]);
});

test("links have a preview", async () => {
	const { word } = readJson("shell.json");
	const og = (html: string) => Object.fromEntries([...html.matchAll(/<meta property="og:(\w+)" content="(.*?)"\/?>/g)].map((m) => [m[1], m[2]]));
	const slots: Record<string, string> = { t: "talo", d: "talo: rakennus", w: "talo", p: "/w/talo", q: "", m: "MAIN" };
	const html = word.parts.reduce((all: string, part: string, i: number) => all + slots[word.slots[i - 1]] + part);
	const all = { talo: og(html), aaropus: og(page("etusivu")), Pähkinä: og(page("pahkina")), "Esimerkit ja sanonnat": og(page("esimerkit")) };
	for (const [title, tags] of Object.entries(all)) {
		assert.equal(tags.title, title);
		assert.ok(tags.description && tags.url.startsWith("https://"));
		assert.equal(read(`site${new URL(tags.image).pathname}`).subarray(1, 4).toString(), "PNG");
	}
	assert.equal(all.talo.url, "https://s.aapelix.dev/w/talo");
	assert.match(html, /itemtype="https:\/\/schema.org\/DefinedTerm">MAIN<meta itemprop="name" content="talo"\/?>/);
	for (const p of [page("omat"), await get("/s?q=kisss")]) assert.deepEqual(og(p), {});
});

test("links point to one meaning or form", async () => {
	const m = slotsOf("varjo")[3];
	const slots: Slots = { t: "varjo", d: "", w: "varjo", p: "/w/varjo", q: "", m };
	const codes = [...m.matchAll(/<li(?: data-sub)? id="m-([0-9a-f]{4})">/g)].map((x) => x[1]);
	assert.equal(codes.length, 4);
	assert.equal(new Set(codes).size, 4);
	const last = toMeaning(slots, codes[3]);
	assert.match(last.d, /^varjo: suora tai välillinen vaikutus/);
	assert.equal(last.q, `?merkitys=${codes[3]}`);
	assert.ok(last.m.includes(`id="m-${codes[3]}" class="linked"`));
	for (const code of [null, "", "0000", "x", `${codes[0]}"`]) assert.equal(toMeaning(slots, code), slots);

	const form = toForm(slots, "varjossa", await get("/api/form/varjo/varjossa"));
	assert.equal(form.t, "varjossa – varjo");
	assert.equal(form.d, "varjo + ssa – inessiivi: missä?");
	assert.ok(form.m.includes("</header><section><h2>varjossa</h2>"));
	assert.equal(toForm(slots, "talossa", await get("/api/form/varjo/talossa")), slots);
	const long = `<li id="m-abcd"><p><span itemprop="description">${"sana &amp; ".repeat(40)}</span>`;
	assert.match(toMeaning({ ...slots, m: long }, "abcd").d, /^varjo: (sana &amp; )+sana( &amp;)?…$/);
});

test("words have a page and are listed", async () => {
	for (const word of ["kissa", "päivä", "häät"]) {
		const [description, name, , main] = slotsOf(word);
		assert.ok(description.startsWith(`${word}: `) && name === word && main.includes(`<h1>${word}</h1>`) && main.includes("Taivutus"));
		if (word === "kissa") {
			assert.match(main, /href="#aikajana".*id="aikajana".*id="alkupera"/s);
			assert.match(main, /id="aikajana".*alku.*Lainattu.*1609.*Varhaisin tieto.*1870.*<b>kissaansa<\/b>.*nyt/s);
		}
	}
	const [path] = page("sanat").match(/\/a\/[0-9a-f]+\/sanat-k\.txt/)!;
	assert.match(read(`site${path}`).toString(), /\nkissa\t2\t/);
	assert.match(page("tilastot"), /saippuakauppias/);
	assert.match(read("site/_/page/sitemap-0.xml").toString(), /<loc>https:\/\/s\.aapelix\.dev\/w\//);
});

test("errors are reported by mail", async () => {
	const mails: any[] = [];
	let [free, left] = [true, 1];
	const env = {
		MAIL_FROM: "from@site.invalid",
		MAIL_TO: "to@site.invalid",
		REPORTS: { limit: async () => ({ success: free }) },
		BUDGET: { idFromName: (name: string) => name, get: () => ({ change: async () => (left-- > 0 ? 1 : null) }) },
		EMAIL: { send: async (m: unknown) => mails.push(m) },
	} as any;
	const send = async (body: unknown, headers: Record<string, string> = { Origin: "https://site.invalid" }) =>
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
	assert.ok(readJson("shell.json").word.parts.at(-1).includes('id="report"'));
});

test("every day has a game that can be won", async () => {
	const days: number = readJson("shell.json").days;
	const games: Sent[] = Array.from({ length: days }, (_, i) => readJson(`site/_/game/${i}`));
	const sorted = (s: string) => [...s].sort().join("");
	const ways: Record<string, (g: Sent) => void> = {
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
