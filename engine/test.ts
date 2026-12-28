/** Tests the parts of the engine that need no files. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { Turns } from "./src/browse.ts";
import { isTrait, sections } from "./src/lines.ts";
import { compare, entryForms, harmony, named, negations, plainForms, spec, syllables, withPossessive } from "./src/morph.ts";
import { CLASSES, LENGTHS, LISTS, P, Rng, known, rare } from "./src/random.ts";
import { marks } from "./src/marks.ts";
import { accents, costOf, isGlued, isSentenceStart, variants } from "./src/spell.ts";
import { range } from "./src/text.ts";
import lines from "./text/lines.txt" with { type: "text" };

const entry = (lemma: string, tn = 0, av = "") => ({ lemma, cut: 0, specs: [spec(tn, av), spec(), spec()], front: spec() });

test("words are inflected", () => {
	for (const [lemma, tn, av, form, want] of [
		["nukkua", 52, "A", "pres.1sg", "nukun"],
		["liukua", 52, "D", "pres.1sg", "liu'un"],
		["viedä", 64, "", "past.3sg", "vei"],
		["juoda", 64, "", "past.3sg", "joi"],
		["myydä", 63, "", "past.3sg", "myi"],
		["hylätä", 73, "D", "pres.1sg", "hylkään"],
		["maata", 73, "D", "past.3sg", "makasi"],
		["koota", 74, "D", "pres.1sg", "kokoan"],
		["paeta", 72, "D", "pres.3sg", "pakenee"],
		["olla", 67, "", "pres.3sg", "on"],
		["seistä", 66, "", "past.3sg", "seisoi"],
		["seistä", 66, "", "pres.pass", "seistään"],
		["ajatella", 67, "C", "pres.1sg", "ajattelen"],
		["ajatella", 67, "C", "pres.pass", "ajatellaan"],
		["rangaista", 66, "G", "past.3sg", "rankaisi"],
		["startata", 73, "C", "pres.1sg", "starttaan"],
		["pro", 18, "", "gen.pl", "proiden"],
		["etsintä", 9, "J", "gen.pl", "etsintöjen"],
		["seitsemän", 10, "", "nom.sg", "seitsemän"],
		["seitsemän", 10, "", "ela.sg", "seitsemästä"],
		["kahdeksan", 10, "", "par.sg", "kahdeksaa"],
		["iltakahdeksan", 10, "", "ela.sg", "iltakahdeksasta"],
		["kymmenen", 32, "", "par.sg", "kymmentä"],
		["kymmenen", 32, "", "ill.sg", "kymmeneen"],
		["paras", 41, "", "gen.sg", "parhaan"],
		["paras", 41, "", "par.sg", "parasta"],
		["korsi", 28, "K", "gen.sg", "korren"],
		["korsi", 28, "K", "par.sg", "kortta"],
		["toimenpide", 48, "F", "par.sg", "toimenpidettä"],
		["maa", 18, "", "gen.pl", "maiden"],
		["kirves", 41, "", "ill.sg", "kirveeseen"],
		["hidas", 41, "F", "gen.sg", "hitaan"],
		["ruis", 41, "D", "gen.sg", "rukiin"],
		["lahje", 48, "L", "gen.sg", "lahkeen"],
		["tytär", 32, "C", "gen.sg", "tyttären"],
		["soitin", 33, "C", "par.pl", "soittimia"],
		["kannel", 49, "J", "gen.sg", "kantelen"],
		["aika", 9, "D", "gen.sg", "ajan"],
		["poika", 10, "D", "ine.pl", "pojissa"],
		["vaaka", 9, "D", "gen.sg", "vaa'an"],
		["reikä", 10, "D", "ine.pl", "rei'issä"],
		["koko", 1, "D", "gen.sg", "koon"],
		["internet", 5, "", "ine.sg", "internetissä"],
		["housut", 1, "", "par.pl", "housuja"],
		["häät", 18, "", "ill.pl", "häihin"],
		["tikkaat", 41, "A", "par.pl", "tikkaita"],
		["avajaiset", 38, "", "ine.pl", "avajaisissa"],
		["nykyvuodet", 27, "", "gen.pl", "nykyvuosien"],
		["kaksospojat", 10, "D", "par.pl", "kaksospoikia"],
		["liittoutuneet", 47, "", "gen.pl", "liittoutuneiden"],
		["veli", 7, "", "gen.sg", "veljen"],
		["neljäs", 45, "", "gen.sg", "neljännen"],
		["vuosi", 27, "", "ess.sg", "vuonna"],
		["lumi", 25, "", "par.sg", "lunta"],
		["meri", 24, "", "par.sg", "merta"],
		["manner", 49, "J", "gen.sg", "mantereen"],
		["askel", 49, "", "gen.sg", "askeleen"],
		["auer", 49, "", "gen.sg", "autereen"],
		["hapan", 33, "B", "ill.sg", "happamaan"],
		["ori", 48, "", "gen.sg", "oriin"],
		["moni", 23, "", "par.sg", "montaa"],
		["ruoka", 10, "D", "gen.sg", "ruuan"],
		["koko", 1, "D", "ine.pl", "ko'oissa"],
		["ikä", 10, "D", "ine.pl", "i'issä"],
		["kevätaika", 9, "D", "gen.sg", "kevätajan"],
		["laatikko", 4, "A", "par.pl", "laatikoita"],
		["sairaala", 14, "", "par.pl", "sairaaloita"],
		["cowboy", 21, "", "ill.sg", "cowboyhin"],
		["CD", 18, "", "ill.sg", "CD:hen"],
		["EU", 18, "", "ill.sg", "EU:hun"],
		["atk", 10, "", "gen.sg", "atk:n"],
		["jokin", 101, "", "ine.sg", "jossain"],
		["kumpikin", 16, "H", "gen.sg", "kummankin"],
		["kulloinenkin", 38, "", "gen.sg", "kulloisenkin"],
		["toisensa", 38, "", "ine.pl", "toisissaan"],
		["tietää", 76, "F", "pcp.past.act", "tiennyt"],
		["soutaa", 55, "F", "past.3sg", "sousi"],
		["saartaa", 57, "K", "past.3sg", "saarsi"],
	] as const)
		assert.ok([...plainForms(lemma, spec(tn, av)).of(named(form)!)].includes(want), `${lemma} ${form}`);
});

test("every part of a numeral is inflected", () => {
	for (const [lemma, form, want] of [
		["kaksikymmentä", "gen.sg", "kahdenkymmenen"],
		["kaksitoista", "ine.sg", "kahdessatoista"],
		["kahdeskymmenes", "gen.sg", "kahdennenkymmenennen"],
		["kahdestoista", "ess.sg", "kahdentenatoista"],
		["jompikumpi", "gen.sg", "jommankumman"],
	])
		assert.equal(entryForms(entry(lemma)).first(named(form)!), want);
});

test("endings take the vowels of a word", () => {
	assert.deepEqual([...entryForms(entry("analyysi", 5)).of(named("par.sg")!)], ["analyysiä", "analyysia"]);
	assert.deepEqual(["cowboy", "aineyhdiste", "kirje"].map(harmony), [true, false, false]);
});

test("the negative verb has its persons", () => {
	assert.deepEqual(negations("eikä"), ["enkä", "etkä", "eikä", "emmekä", "ettekä", "eivätkä"]);
});

test("possessive suffixes are added", () => {
	for (const [lemma, tn, av, form, owner, want] of [
		["talo", 1, "", "nom.sg", "ni", "taloni"],
		["talo", 1, "", "ine.sg", "nsa", "talossaan"],
		["katu", 1, "F", "gen.sg", "si", "katusi"],
		["katu", 1, "F", "ade.sg", "si", "kadullasi"],
		["vesi", 27, "", "nom.sg", "mme", "vetemme"],
		["koira", 10, "", "ill.sg", "nsa", "koiraansa"],
		["koira", 10, "", "tra.sg", "nne", "koiraksenne"],
		["sakset", 7, "", "nom.pl", "nsa", "saksensa"],
	] as const) {
		const forms = plainForms(lemma, spec(tn, av));
		const tag = named(form)!;
		assert.equal(withPossessive(forms, tag, forms.first(tag)!, owner), want);
	}
});

test("adjectives are compared", () => {
	const compared = (lemma: string, tn: number, av: string) => compare(plainForms(lemma, spec(tn, av)), entry(lemma, tn, av));
	for (const [lemma, tn, av, better, best] of [
		["suuri", 26, "", "suurempi", "suurin"],
		["vanha", 9, "", "vanhempi", "vanhin"],
		["mukava", 10, "", "mukavampi", "mukavin"],
		["kaunis", 41, "", "kauniimpi", "kaunein"],
		["helppo", 1, "B", "helpompi", "helpoin"],
		["raaka", 9, "D", "raaempi", "raain"],
		["kiltti", 5, "C", "kiltimpi", "kiltein"],
		["vapaa", 17, "", "vapaampi", "vapain"],
		["uusi", 27, "", "uudempi", "uusin"],
		["hyvä", 10, "", "parempi", "paras"],
		["lämmin", 35, "H", "lämpimämpi", "lämpimin"],
	] as const) {
		const c = compared(lemma, tn, av)!;
		assert.deepEqual([c.better[0], c.best[0]], [better, best]);
	}
	assert.equal(compared("suurempi", 16, "H"), undefined);
});

test("words are split into syllables", () => {
	const words = "ta·vu·tus kie·li yö kant·taa myrs·ky ai·e hy·ee·na kau·an lii·an va·pa·us va·pau·den val·ti·o he·ro·ii·ni ra·kas·tau·tu·a stra·te·gi·a raa'·an i·de·oi·da";
	for (const w of words.split(" ")) assert.equal(syllables(w.replaceAll("·", "")).join("·"), w);
});

test("edits are counted", () => {
	for (const [a, b, want] of [
		["kissa", "kissa", 0],
		["kisa", "kissa", 1],
		["paiva", "päivä", 2],
		["ksisa", "kissa", 2],
		["talo", "kalo", 2],
		["", "ab", 4],
	] as const)
		assert.equal(costOf(a, b), want, `${a} ${b}`);
});

test("accents are tried", () => {
	assert.ok(accents("paiva").includes("päivä"));
	assert.deepEqual(accents("kissin"), []);
});

test("starts of sentences are known", () => {
	for (const [before, want] of [
		["", true],
		["Hei. ", true],
		["Hän sanoi: \"", true],
		["rivi\n- ", true],
		["ja ", false],
		["(ja) ", false],
	] as const)
		assert.equal(isSentenceStart(before), want, before);
});

test("parts of something else are known", () => {
	for (const [text, want] of [
		["(sana)", false],
		["'sana'", false],
		["x sana. Y", false],
		["esimerkki.sana", true],
		["sana@posti.fi", true],
		["https://sana.fi/polku", true],
		["show'sana", true],
		["12sana", true],
		["sana- ja", true],
	] as const) {
		const at = text.indexOf("sana");
		assert.equal(isGlued(text, at, at + 4), want, text);
	}
});

test("spaces and marks are checked", () => {
	const mended = (text: string) => marks(text).sort((a, b) => b.start - a.start).reduce((s, i) => s.slice(0, i.start) + (i.fixes[0] ?? "?") + s.slice(i.end), text);
	for (const [text, want] of [
		["yksi , kaksi", "yksi, kaksi"],
		["yksi ,kaksi", "yksi, kaksi"],
		["yksi,kaksi", "yksi, kaksi"],
		["Loppu.Alku", "Loppu. Alku"],
		["yksi  kaksi", "yksi kaksi"],
		["( yksi )", "(yksi)"],
		["yksi,, kaksi..", "yksi, kaksi."],
		["20% ja 5,5kg", "20 % ja 5,5 kg"],
		["Turku - Oulu, 8-16", "Turku – Oulu, 8–16"],
		["klo 9:15", "klo 9.15"],
		["yksi (kaksi", "yksi ?kaksi"],
	])
		assert.equal(mended(text), want);
	for (const text of ["https://a.fi/b,cd?e=10-20", "Hei... :) :( ;)", "2020-12-28", "040-1234567", "3,5 ja 1.5.2020", "x@y.fi", "Mitä?! Ei!!", "a) yksi", "  sisennys"]) assert.deepEqual(marks(text), [], text);
});

test("regular variants are known", () => {
	for (const [w, want] of [
		["kielten", "kielien"],
		["ollessaan", "ollessa"],
		["käytetä", "käytetään"],
		["joitain", "joitakin"],
		["voittaakseen", "voittaa"],
		["romaaneja", "romaaneita"],
		["talokin", "talo"],
	])
		assert.ok(variants(w).includes(want), w);
});

test("the lines of funny texts are sound", () => {
	const RUDE = /perse|persi|pask|pieru|piere|helvet|perkel|saatan|jumalaut|munassa/;
	const NAMES = ["loppu", "johdanto", "ennen", "jälkeen", "paluu", "pila", "toisto", "verbi", "kielto", "laatusana", "nimisana"];
	const seen = new Set<string>();
	sections(lines, (name, tags, text) => {
		assert.ok(NAMES.includes(name), name);
		assert.ok(!seen.has(`${name} ${text}`), `repeats ${text}`);
		seen.add(`${name} ${text}`);
		for (const t of tags.map((t) => t.replace(/^!+/, ""))) assert.ok(isTrait(t), `unknown tag ${t}`);
		assert.ok(!RUDE.test(text.toLowerCase()) || tags.includes("törkeä"), `rude without the tag: ${text}`);
	});
	assert.ok(seen.size);
});

test("lists have their own places", () => {
	const classes = CLASSES.flatMap((_, i) => [known(i), rare(i)]);
	const others = [P.NOUNS, P.ADJECTIVES, P.VERBS, P.TAKES, P.MANNERS, P.NAMES, P.GROUPS];
	const all = [...classes, ...others, ...LENGTHS.map((_, i) => P.SENTENCES + i)];
	assert.deepEqual(all, range(0, LISTS));
});

test("draws are even", () => {
	const r = new Rng(1n);
	const n = Array(5).fill(0);
	for (let i = 0; i < 5000; i++) n[r.below(5)]++;
	assert.ok(
		n.every((n) => n > 900 && n < 1100),
		n.join(" "),
	);
});

test("few run at the same time", async () => {
	const turns = new Turns(2);
	let [now, most] = [0, 0];
	const done = await Promise.allSettled(
		range(0, 6).map((i) =>
			turns.run(async () => {
				most = Math.max(most, ++now);
				await Bun.sleep(1);
				now--;
				if (i % 2) throw new Error("odd");
				return i;
			})
		)
	);
	assert.equal(most, 2);
	assert.deepEqual(done.map((d) => (d.status === "fulfilled" ? d.value : "")), [0, "", 2, "", 4, ""]);
});
