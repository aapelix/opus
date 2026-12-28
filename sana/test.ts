import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { test } from "node:test";
import { jsx } from "preact/jsx-runtime";
import { render } from "preact-render-to-string";
import { Base } from "./pages/base.tsx";
import type { Page } from "./pages/page.ts";
import { Virhe } from "./pages/virhe.tsx";
import word from "./web/ts/word.ts" with { type: "file" };
import { suits } from "../engine/src/random.ts";
import { Items } from "../engine/src/browse.ts";
import { dateOf, packed, starts } from "./src/browse.ts";
import { ADJ, SURU, VERB, YSO, indexOf, openDict, type Index } from "./src/engine.ts";
import type { Origin } from "./src/etym.ts";
import { CYCLES, deal, shuffled } from "./src/game/draw.ts";
import { turns } from "./src/game/index.ts";
import { doubt, potential } from "./src/game/potential.ts";
import { highlight, isName } from "./src/harvest/index.ts";
import { build, extend } from "./src/lexicon.ts";
import { sections } from "./src/names.ts";
import { KNOWN_NAMES, NAMES, groups, noUse, takesOf } from "./src/random/index.ts";
import { ALONE, PARTIAL, SUBJECT } from "./src/random/parse.ts";
import { Rhymes } from "./src/rhymes.ts";
import { Senses, key, save, tidy, wikt } from "./src/senses.ts";
import { ROWS, harmony, isPalindrome, lists, longest } from "./src/stats.ts";
import { PAGES } from "./src/site.ts";
import { synonymsOf, type Synonyms } from "./src/synonyms.ts";
import { found, isCut, marked, others, steps, yearOf } from "./src/timeline.ts";

/** indexed builds the index of some words, each with its class and type. */
async function indexed(words: string): Promise<Index> {
	const dir = fs.mkdtempSync(`${os.tmpdir()}/sana-`);
	const rows = words.trim().split("\n").map((l) => l.trim().split(" "));
	fs.writeFileSync(`${dir}/words.tsv`, rows.map(([lemma, pos, type, extra = ""]) => [lemma, "", pos, type, extra].join("\t")).join("\n"));
	await build([`${dir}/words.tsv`], dir);
	const ix = indexOf(openDict(dir));
	fs.rmSync(dir, { recursive: true });
	return ix;
}

test("compounds are taken apart", async () => {
	const ix = await indexed(`
		talvi substantiivi 7
		sota substantiivi 10*F
		isotaa verbi 53
		ruoka substantiivi 10*D
		lista substantiivi 9
		kalistaa verbi 53
		kala substantiivi 9
		paikka substantiivi 9*A
		mieli substantiivi 26
		ahdas adjektiivi 41*F
		pako substantiivi 1*D
		huone substantiivi 48
		peli substantiivi 5
		epeli substantiivi 6
		kirje substantiivi 48
		talvisota substantiivi 50
		ruokalista substantiivi 50
		kalapaikat substantiivi 50
		pakohuonepeli substantiivi 50
		ahdasmielinen adjektiivi 50
		ahdasmielisyys substantiivi 50
		kaksivuotias adjektiivi 50
		kalakirje substantiivi 48 wikt`);
	for (const [word, form, tn] of [
		["talvi|sota", "talvisodan", 10],
		["ruoka|lista", "ruokalistan", 9],
		["kala|paikat", "kalapaikoissa", 9],
		["pakohuone|peli", "pakohuonepelin", 5],
		["ahdas|mielinen", "ahdasmielisiä", 38],
		["|ahdasmielisyys", "ahdasmielisyyttä", 40],
		["|kaksivuotias", "kaksivuotiaita", 41],
		["kala|kirje", "kalakirjettä", 48],
	] as const) {
		const [id] = ix.byLemma(word.replace("|", ""));
		const { cut, specs } = ix.rec(id);
		assert.deepEqual([cut, specs[0].tn], [word.indexOf("|"), tn], word);
		assert(ix.lookup(form).includes(id), form);
	}
});

test("compounds that other files have are added last", async () => {
	const dir = fs.mkdtempSync(`${os.tmpdir()}/sana-`);
	const lines = (name: string, all: object[]) => fs.writeFileSync(`${dir}/${name}.jsonl`, all.map((x) => JSON.stringify(x)).join("\n"));
	fs.writeFileSync(`${dir}/words.tsv`, "vesi\t\tsubstantiivi\t27\nkello\t\tsubstantiivi\t1\npestä\t\tverbi\t66\n");
	await build([`${dir}/words.tsv`], dir);
	save([[wikt({ word: "vesi" })], [], []], dir);
	lines("sv", [{ words: ["vesikello", "vesi", "Vesikello", "vesipestä", "blorbo"] }]);
	lines("yso", [{ name: "kellovesi (laatu)" }, { name: "vesikellot" }, { name: "vesikello" }]);
	await extend(dir);
	const ix = indexOf(openDict(dir));
	const added = Array.from(ix.all(), ([, r]) => r).slice(3);
	assert.deepEqual(added.map((r) => [r.lemma, r.source]), [["vesikello", SURU], ["vesipestä", SURU], ["kellovesi", YSO]]);
	assert.equal(added[1].pos, VERB);
	assert.deepEqual(ix.lookup("kellovedessä"), [5]);
	const senses = Senses.open(dir);
	assert.deepEqual([senses.n, senses.of(0)[0].word, senses.of(5)], [6, "vesi", []]);
	fs.rmSync(dir, { recursive: true });
});

test("synonyms are told once, the closest first", () => {
	const of = (pos: Synonyms["pos"], en: string, words: string): Synonyms => ({ pos, en: [en], words: words.split(" ") });
	const all = [of("a", "bulky", "iso kömpelö"), of("a", "large", "iso suuri kookas"), of("a", "great", "iso valtava suuri"), of("n", "deal", "iso kasa läjä")];
	const said = synonymsOf("iso", ADJ, all).map((s) => [s.en[0], ...s.words]);
	assert.deepEqual(said, [["large", "suuri", "kookas"], ["great", "valtava"], ["bulky", "kömpelö"]]);
});

test("the potential mood", async () => {
	const ix = await indexed(`
		saattaa verbi 56*C
		taitaa verbi 54*F
		olla verbi 67
		tulla verbi 67
		nukkua verbi 52*A
		unohtaa verbi 53*F
		rikkoa verbi 52*A
		ehkä adverbi 99
		kai adverbi 99
		kenties adverbi 99
		todennäköisesti adverbi 99
		varmaankin adverbi 99
		luultavasti adverbi 99
		totta adverbi 99
		helposti adverbi 99
		sairas adjektiivi 41
		vieras substantiivi 41
		kala substantiivi 9`);
	for (const [text, want] of [
		["Vieras ehkä tulee.", "Vieras tullee."],
		["Ehkä vieras on sairas.", "Vieras lienee sairas."],
		["Vieraat saattoivat unohtaa kalan.", "Vieraat lienevät unohtaneet kalan."],
		["Kala saatettiin unohtaa.", "Kala lienee unohdettu."],
		["Saatan nukkua.", "Nukkunen."],
		["Vieras saattaa olla sairas.", "Vieras lienee sairas."],
		["Vieras ei ehkä tule.", "Vieras ei tulle."],
		["Vieras ei luultavasti tullut.", "Vieras ei liene tullut."],
		["Kalan saattaa rikkoa helposti.", undefined],
		["Älä ehkä tule.", undefined],
		["Totta kai vieras tulee.", undefined],
		["Vieras tulee.", undefined],
	] as const) {
		assert.equal(potential(ix, text)?.[0], want, text);
	}
	for (let way = 0n; way < 40n; way++) {
		const text = doubt(ix, "Vieras unohti kalan.", way)!;
		assert.equal(potential(ix, text)?.[0], "Vieras lienee unohtanut kalan.", text);
	}
});

test("dates of sources", () => {
	assert.equal(dateOf("Eduskunnan täysistunto 24.10.2025 (PTK 102/2025 vp)"), 20251024);
	assert.equal(dateOf("Aleksis Kivi: Seitsemän veljestä (1870)"), 18700000);
	assert.equal(dateOf("Ps. 25:3"), 0);
});

test("rhymes", () => {
	for (const [a, b, syllables] of [
		["ta·lo", "va·lo", 2],
		["yö", "työ", 1],
		["o·pet·ta·ja", "lo·pet·ta·ja", 4],
		["ta·lo", "ki·vi·ta·lo", 0],
		["ta·lo", "ta·lo", 0],
		["ta·lo", "tal·lo", 0],
		["ka·la", "kä·lä", 0],
	] as const) {
		const r = new Rhymes();
		const [x, y] = [a, b].map((w) => w.split("·")).map((parts) => ({ parts, head: parts.length }));
		r.add(b, y, false);
		assert.deepEqual(r.of(x), syllables ? [{ syllables, words: [b] }] : [], `${a} ${b}`);
	}
});

test("what words are made of", () => {
	for (const [w, vowels, ...want] of [
		["talo", 0, 1, 1, false],
		["kylä", 1, 1, 1, false],
		["tie", 2, 2, 1, false],
		["hääyöaie", 3, 7, 1, false],
		["saippuakauppias", 0, 2, 2, true],
		["ångström", 1, 1, 5, false],
	] as const) {
		assert.deepEqual([harmony(w), ...ROWS.map((r) => longest(w, r)), isPalindrome(w)], [vowels, ...want], w);
	}
});

test("the words of each letter", () => {
	const all = ["aamu", "auto", "äiti", "öljy"].map((word) => ({ word, pos: 1, syllables: 2 }));
	const want = [
		["a", "aamu\t2\t1\nauto\t2\t1\n"],
		["ä", "äiti\t2\t1\n"],
		["ö", "öljy\t2\t1\n"],
	];
	assert.deepEqual(lists(all), want);
});

const ex = (text: string, source = "", url = "") => ({ lemma: "kala", text, original: "", source, url, sense: "" });

test("years of quotes", () => {
	const year = (source: string, url = "") => yearOf(new Map([["7", 1921]]), { source, url });
	assert.equal(year("Raamattu 1776: Jobin kirja 1:1"), 1776);
	assert.equal(year("Aleksis Kivi: Seitsemän veljestä (1870), Eero", "https://www.gutenberg.org/ebooks/11940"), 1870);
	assert.equal(year("Eduskunnan täysistunto 19.12.2016 (PTK 137/2016 vp)"), 2016);
	assert.equal(year("Finlex, säädös 625/2012"), 2012);
	assert.equal(year("Juhani Aho: Lastuja", "https://www.gutenberg.org/ebooks/7"), 1921);
	assert.equal(year("Juhani Aho: Lastuja", "https://www.gutenberg.org/ebooks/8"), undefined);
	assert.notEqual(year("Wikipedia: Titanic (1997)"), 1997);
});

test("old spellings", () => {
	assert.equal(found("Ioca warahin, se caicki ylesnouse", "varhain"), "Ioca **warahin**, se caicki ylesnouse");
	assert.equal(found("Ota liwerstikkua ja juuria", "kenkä"), "Ota liwerstikkua ja juuria");
	const x = { text: "**Valistus** on sielun silmä.", original: "Walistus on sielun silmä." };
	assert.equal(marked(x), "**Walistus** on sielun silmä.");
});

test("wiki markup is left out", () => {
	for (const [text, want] of [
		["[[kirja]]sta", "kirjasta"],
		["[[eläin|eläimestä]] tai [[ihminen|ihmisestä]]", "eläimestä tai ihmisestä"],
		["ärsyttäviä[[sic|[sic]]] sanoja", "ärsyttäviä[sic] sanoja"],
		["{{fi-ei|kieltoverbin kanssa}}", "kieltoverbin kanssa"],
		["vuodeksi {{#expr: + {}}}.", "vuodeksi."],
		["{{määritelmä/puuttuu|k={}}}", ""],
		["jo ''kunnossa'' [1]", "jo ''kunnossa'' [1]"],
	])
		assert.equal(tidy(text), want);
	const x = wikt({
		senses: [{ kind: "def", text: "kulua", domain: ["arki", "[[aika", "ajasta]]"] }],
		related: [["Johdokset", ["matkustaa}}; (''vanhoja'') {{l", "fi", "matkia"]], ["Synonyymit", ["fi", "a, b"]]],
	});
	assert.deepEqual(x.senses[0].domain, ["arki", "ajasta"]);
	assert.deepEqual(x.related, [["Johdokset", ["matkustaa", "matkia"]], ["Synonyymit", ["fi", "a, b"]]]);
});

test("the timeline of a word", () => {
	const all = [ex("a **kala**", "Raamattu 1776: x"), ex("b **kala**", "Elias Lönnrot: y (1842)"), ex("c **kala**", "Tatoeba: z")];
	assert.deepEqual(steps(new Map(), "kala", [], [], all), []);
	const span = (t: string) => [{ k: "", t }];
	const derived = [{ word: "kalastaa", first: span("1800"), note: [] }];
	const article = { head: "kala", depth: -1, first: span("Florinus 1702"), derived, chain: [], since: "" };
	const origin = { via: "", gloss: "", article } as unknown as Origin;
	const when = steps(new Map(), "kala", [origin], [], all).map((s) => s.when);
	assert.deepEqual(when, ["1702", "1776", "1800", "1842", "nyt"]);
});

test("quotes are of the word itself", () => {
	const block = (pos: string, text: string) => wikt({ pos, senses: [{ kind: "def", text }] });
	const all = others([block("subst", "hetki"), block("adv", "melko")]);
	assert(all.has(key("melko")) && !all.has(key("hetki")) && !all.has(""));
	assert(isCut(ex("joulu-, **tammi**- ja helmikuussa")));
	assert(!isCut(ex("iso-**tammi** – ja muut")));
});

test("modes take turns", () => {
	const all = turns();
	assert.equal(all.length, CYCLES * new Set(all).size);
	assert(all.every((mode, i) => mode !== all[i - 1]));
});

test("after the first pass a game takes what has not come the longest", () => {
	const items = Array.from({ length: 10 }, (_, i) => `${i}`);
	const used = new Map([["3", 1]]);
	const came = Array.from({ length: 20 }, (_, i) => {
		const [x] = deal(items, { day: i + 2, seed: BigInt(i), mode: 0, pass: 1, cycle: 0, used }, (x) => x);
		return x;
	});
	assert.equal(came[9], "3");
	assert.equal(new Set(came.slice(0, 10)).size, 10);
	assert.deepEqual(came.slice(10), came.slice(0, 10));
});

test("shuffling keeps all", () => {
	const v = ["a", "a", "b", "c"];
	assert.deepEqual(shuffled(v, 7n).sort(), v);
});

test("names in sentences", () => {
	for (const [lemma, text, want] of [
		["kuusi", "Sen kirjoitti Matti Kuusi.", true],
		["kuusi", "Kuusi humisi.", false],
		["kuusi", 'Hän sanoi: "Kuusi humisi."', false],
		["kuusi", "Siellä humisi kuusi.", false],
		["Suomi", "Se on Suomi.", false],
	] as const) {
		assert.equal(isName(lemma, lemma.toLowerCase(), text), want, text);
	}
});

test("the word is marked in its example", () => {
	assert.equal(highlight("Iso -kissa- nukkui.", "kissa"), "Iso -**kissa**- nukkui.");
});

test("verbs take what they often have", () => {
	const CASE = 1 << 3;
	const use = noUse();
	use.n = 100;
	for (const [bit, n] of [
		[PARTIAL, 5],
		[ALONE, 95],
		[SUBJECT, 90],
		[CASE, 70],
	]) {
		use.has[Math.log2(bit)] = n;
	}
	const takes = takesOf(use);
	assert(suits(takes, ALONE | SUBJECT | CASE));
	assert(!suits(takes, PARTIAL | SUBJECT | CASE));
	// It nearly always has the case that is missing here.
	assert(!suits(takes, ALONE | SUBJECT));
});

test("names have every class", () => {
	const listed = new Map(sections());
	assert(NAMES.every((c) => listed.get(c)!.length > KNOWN_NAMES));
	assert(groups().every((g) => g.length > 1));
});

test("words that start alike are listed together", () => {
	const words = ["k", "ka", "kala", "kana", "ki", "ä", "äiti"].map((w, i): [string, Uint32Array[]] => [w, [Uint32Array.of(i, 40 + i)]]);
	const found = [...starts(words, 100, 2)].map(([w, items]) => [w, ...items.flatMap((v) => [...v])]);
	assert.deepEqual(found, [
		["k*", 0, 1, 2, 3, 4, 40, 41, 42, 43, 44],
		["ka*", 1, 2, 3, 41, 42, 43],
	]);
});

test("long lists are packed as bits", () => {
	for (const [step, isShorter] of [[1, false], [3, false], [9, true], [500, true]] as const) {
		const items = Uint32Array.from({ length: Math.ceil(1000 / step) }, (_, i) => i * step);
		const b = packed([items.subarray(0, 1), items.subarray(1)], 1000);
		assert.equal(b.length < 128, isShorter);
		const set = new Items(1000);
		set.addAll(b);
		assert.deepEqual(set.list(), [...items]);
	}
});

/** sought gives the ids that a script is sure to find, and those of what it imports. */
async function sought(script: string): Promise<string[]> {
	const { outputs } = await Bun.build({ entrypoints: [script], target: "browser" });
	return [...(await outputs[0].text()).matchAll(/\bel\("([\w-]+)"\)|\$\("#([\w-]+)/g)].map((m) => m[1] ?? m[2]);
}

test("scripts find what they seek on their pages", async () => {
	const site = { host: "", version: "", path: (name: string) => name, script: (file: string) => file };
	const needs = { site, size: 1, files: "", count: "", letters: [] };
	const pages = { ...PAGES, word: { title: "", script: word, main: () => jsx(Virhe, {}) } };
	const seen: Record<string, string> = {};
	for (const page of Object.values(pages) as Page<unknown>[]) {
		const html = render(jsx(Base, { meta: page, site, theme: "", children: page.main(needs) }));
		for (const [, script] of html.matchAll(/<script type="module" src="(.*?)"/g)) seen[script] = (seen[script] ?? "") + html;
	}
	for (const [script, html] of Object.entries(seen)) {
		const missing = (await sought(script)).filter((id) => !html.includes(`id="${id}"`));
		assert.deepEqual(missing, [], script);
	}
});
