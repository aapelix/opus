/** Makes Pähkinä: a small game for each day. sana/web/ts/game.ts plays them. */

import { BOOK, LAW, PARLIAMENT, PROVERB, WIKIPEDIA, plain } from "../browse.ts";
import { each } from "../each.ts";
import { ADJ, ADV, F, indexOf, type Index, SUBST, VERB, type Dict } from "../engine.ts";
import { bytes, lowerFirst, matchCase, norm, order, range, runes, take, tokens, unique } from "../text.ts";
import { cut } from "../words.ts";
import { CYCLES, deal, draw, fresh, isGrim, mix, shuffled, sortBy, type Day } from "./draw.ts";
import { FIRST, type Sent as Game, type SentRound as Round } from "./game.ts";
import { PARTS, Pools, letterSet, type Compound, type Quote, type Saying, type Word } from "./pools.ts";

const OPEN = SUBST | ADJ | VERB | ADV;

const GAME = ["way", "title", "help", "rounds", "word", "words", "rare"] as const;
const ROUND = ["ask", "note", "options", "tiles", "answers", "source", "url", "lemma"] as const;

/** filled leaves out what is empty and puts the rest in the order of keys. */
function filled<T extends { [K in keyof T]?: { length: number } }>(keys: readonly (keyof T)[], x: T): Partial<T> {
	const out: Partial<T> = {};
	for (const k of keys) if (x[k]?.length) out[k] = x[k];
	return out;
}

type Make = (p: Pools, ix: Index, day: Day) => Partial<Game>;

const MODES: [string, string, Make][] = [
	["Arvaa sana", "Sana on perusmuodossa. Vihreä kirjain on oikealla paikalla. Keltainen kirjain on sanassa, mutta eri kohdassa.", guess],
	[
		"Seitsemän kirjainta",
		"Keksi vähintään neljän kirjaimen sanoja perusmuodossa. Keskimmäinen kirjain on joka sanassa, ja samaa kirjainta saa käyttää monta kertaa. Ainakin yhdessä sanassa on jokainen kirjain. Lopeta, kun siltä tuntuu.",
		hive,
	],
	["Mistä lainaus on?", "Päättele, mistä teksti on peräisin. Joka kohdassa on yksi yritys.", sources],
	[
		"Muuta potentiaaliin",
		"Kirjoita koko lause niin, että verbi on potentiaalissa ja epävarmuutta ilmaiseva sana jää pois. Hän ehkä tulee → Hän tullee. Hän saattoi tulla → Hän lienee tullut. Yrityksiä on kolme.",
		potentials,
	],
	["Mikä sana?", "Valitse selitystä vastaava sana. Joka kohdassa on yksi yritys.", named],
	["Mitä se tarkoittaa?", "Valitse sanan selitys. Joka kohdassa on yksi yritys.", meanings],
	["Kokoa sana", "Järjestä kirjaimet sanaksi. Sana on perusmuodossa. Yrityksiä on kolme.", scrambled],
	["Kokoa sanonta", "Järjestä sanat sanonnaksi. Yrityksiä on kolme.", sayings],
	["Yhteinen osa", "Keksi sana, joka sopii jokaisen yhdyssanan puuttuvaksi osaksi. Yrityksiä on kolme.", shared],
	["Taivuta sana", "Kirjoita sana pyydetyssä muodossa. Yrityksiä on kolme.", inflected],
	["Täytä aukko", "Valitse lauseesta puuttuva sana. Joka kohdassa on yksi yritys.", gaps],
];

/** tiles puts the parts of an answer in another order. */
function tiles(parts: string[], seed: bigint): string[] {
	for (let i = 0n; ; i++) {
		const v = shuffled(parts, seed + i);
		if (v.some((x, k) => x !== parts[k])) return v;
	}
}

/** rounds takes the first n rounds that work out. */
function rounds<T>(all: Iterable<T>, n: number, round: (x: T, i: number) => Round | undefined): Round[] {
	const out: Round[] = [];
	let i = 0;
	for (const x of all) {
		const r = round(x, i++);
		if (r && out.push(r) === n) break;
	}
	return out;
}

function played(all: Round[]): Partial<Game> {
	// The order of keys is that of ROUND.
	return { way: "rounds", rounds: all.map((r) => ({ ask: r.ask, ...filled(ROUND, r), answers: r.answers })) };
}

/** choice asks to pick the right one of four. */
function choice(ask: string, right: string, others: string[], seed: bigint): Round {
	return { ask, options: shuffled([right, ...others], seed), answers: [right] };
}

const lemmaOf = (w: Word) => w.lemma;
const textOf = (x: { text: string }) => x.text;

function guess(p: Pools, _: Index, day: Day): Partial<Game> {
	const n = 4 + Number(mix(day.seed) % 5n);
	const fit = p.common((w) => runes(w.lemma) === n && w.pos & OPEN);
	const [{ lemma }] = deal(fit, day, lemmaOf);
	return { way: "guess", word: lemma };
}

function hive(p: Pools, _: Index, day: Day): Partial<Game> {
	const letters = (w: Word) => unique(w.lemma).sort(order);
	const fit = p.common((w) => letters(w).length === 7);
	for (const w of deal(fit, day, (w) => String(letterSet(w.lemma)))) {
		const set = letterSet(w.lemma);
		for (const middle of shuffled(letters(w), day.seed)) {
			const bit = letterSet(middle);
			const fits = p.lists.all.filter((x) => !(x.letters & ~set) && x.letters & bit && runes(x.word) >= 4);
			const known = fits.filter((x) => x.known);
			if (known.length < 12 || known.length > 40) continue;
			const rest = letters(w).filter((l) => l !== middle);
			const word = middle + shuffled(rest, day.seed).join("");
			return { way: "hive", word, words: known.map((x) => x.word), rare: fits.filter((x) => !x.known).map((x) => x.word) };
		}
	}
	throw new Error("no letters make enough words");
}

/** without leaves out what stands between two marks. */
function without(s: string, from: string, to: string): string {
	const [a, rest] = cut(s, from) ?? [s, ""];
	const after = cut(rest, to);
	return after ? a + after[1] : s;
}

/**
 * book gives a name such as "Aleksis Kivi: Seitsemän veljestä (1870)" without
 * who speaks, an author's full name and the number of volumes.
 */
function book(source: string): string {
	const at = source.indexOf("), ");
	const name = at < 0 ? source : source.slice(0, at + 1);
	const parts = cut(name, ": ");
	return parts ? `${without(parts[0], " (", ")")}: ${without(parts[1], " (of", ")")}` : name;
}

const NAMES: Record<number, string> = {
	[PARLIAMENT]: "Eduskunnan täysistunto",
	[LAW]: "Suomen laki",
	[WIKIPEDIA]: "Wikipedia",
	[PROVERB]: "Vanha sananlasku",
};

const nameOf = (q: Quote) => NAMES[q.kind] ?? book(q.source);

function sources(p: Pools, _: Index, day: Day): Partial<Game> {
	const KINDS = [BOOK, PARLIAMENT, LAW, WIKIPEDIA, PROVERB];
	const of = (kind: number) => p.lists.quotes.filter((q) => q.kind === kind);
	const round = (i: number) => {
		const seed = mix(day.seed + BigInt(i));
		const [kind, ...rest] = sortBy(KINDS, (k) => mix(seed + BigInt(k)));
		const [q] = fresh(of(kind), seed, day, textOf);
		const others = rest.slice(0, 3).map((k) => nameOf(draw(of(k), seed + 1n, textOf)[0]));
		return { source: q.source, url: q.url, ...choice(q.text, nameOf(q), others, seed) };
	};
	return played(range(0, 5).map(round));
}

function potentials(p: Pools, _: Index, day: Day): Partial<Game> {
	return played(rounds(deal(p.lists.doubts, day, textOf), 3, ({ text, said, source, url }) => ({ ask: text, answers: said, source, url })));
}

/** isAlike is true of words that mean the same or tell of each other. */
function isAlike(a: Word, b: Word): boolean {
	const tells = (a: Word, b: Word) => a.synonyms.includes(b.lemma) || !!a.meaning?.includes(b.lemma);
	return a.meaning === b.meaning || tells(a, b) || tells(b, a);
}

/** explained makes rounds of a word with a meaning and three others of its class. */
function explained(p: Pools, day: Day, round: (w: Word, others: Word[], seed: bigint) => Round): Partial<Game> {
	const all = p.known((w) => w.meaning && w.pos & OPEN);
	return played(
		rounds(deal(all, day, lemmaOf), 5, (w, i) => {
			const seed = mix(day.seed + BigInt(i));
			const fit = all.filter((x) => (x.pos & OPEN) === (w.pos & OPEN) && x.lemma !== w.lemma && !isAlike(w, x));
			const told = new Set<string>();
			const others = draw(fit, seed, lemmaOf).filter((x) => told.size < told.add(x.meaning!).size);
			return others.length < 3 ? undefined : { lemma: w.lemma, ...round(w, others.slice(0, 3), seed) };
		}),
	);
}

function named(p: Pools, _: Index, day: Day): Partial<Game> {
	return explained(p, day, (w, others, seed) => choice(w.meaning!, w.lemma, others.map(lemmaOf), seed));
}

function meanings(p: Pools, _: Index, day: Day): Partial<Game> {
	const told = (o: Word) => o.meaning!;
	return explained(p, day, (w, others, seed) => choice(w.lemma, w.meaning!, others.map(told), seed));
}

function scrambled(p: Pools, _: Index, day: Day): Partial<Game> {
	const letters = (w: string) => Array.from(w).sort().join("");
	const fit = p.common((w) => runes(w.lemma) >= 6 && runes(w.lemma) <= 9 && w.meaning && w.pos & OPEN);
	return played(
		rounds(deal(fit, day, lemmaOf), 4, ({ lemma, meaning }) => {
			const [set, own] = [letterSet(lemma), letters(lemma)];
			const same = p.lists.all.filter((x) => x.letters === set && x.word !== lemma && letters(x.word) === own && !isGrim(x.word));
			return { ask: meaning!, tiles: tiles([...lemma], day.seed ^ BigInt(set)), answers: [lemma, ...same.map((x) => x.word)], lemma };
		}),
	);
}

/** moved puts the last of the words at a place. */
const moved = (words: string[], to: number) => [...words.slice(0, to), words[words.length - 1], ...words.slice(to, -1)].join(" ");

function sayings(p: Pools, ix: Index, day: Day): Partial<Game> {
	const forms = (w: string) => ix.analyse(w).flatMap((a) => a.tags);
	const isAlike = (a: string, b: string) => forms(a).some((t) => forms(b).includes(t));
	const round = (s: Saying) => {
		const phrase = lowerFirst(s.phrase);
		const words = phrase.split(" ");
		const answers = [phrase];
		// "kuin yö ja päivä" is also "kuin päivä ja yö".
		const i = words.indexOf("ja");
		if (i > 0 && i + 1 < words.length && isAlike(words[i - 1], words[i + 1])) {
			answers.push(words.with(i - 1, words[i + 1]).with(i + 1, words[i - 1]).join(" "));
		}
		// "vanha koira ei uusia temppuja opi" is also "vanha koira ei opi uusia temppuja".
		const isMoved = ix.analyse(words[words.length - 1]).some((a) => ix.posOf(ix.rec(a.id).lemma) & (VERB | ADJ | ADV));
		if (isMoved && !phrase.includes(",")) {
			const from = words.findLastIndex((w) => w === "ja" || w === "kuin");
			for (let k = from < 0 ? 1 : from + 2; k < words.length - 1; k++) answers.push(moved(words, k));
		}
		return {
			ask: s.gloss,
			note: `${s.proverb ? "Sananlasku" : "Sanonta"}, jonka ensimmäinen sana on ”${words[0]}”`,
			tiles: tiles(words, day.seed ^ BigInt(bytes(phrase))),
			answers,
		};
	};
	return played(
		rounds(
			deal(p.lists.sayings, day, (s) => s.phrase),
			3,
			round,
		),
	);
}

/** partsWith gives the words that make a compound with each of the others. */
function partsWith(p: Pools, ix: Index, { part, first }: Compound, others: string[]): string[] {
	if (first) return p.known((w) => others.every((r) => p.hasStarting(w.lemma + r))).map(lemmaOf);
	const kind = ix.posOf(part);
	// "putkia" may be of "putki" or "putka", so it proves neither.
	const word = (form: string) => {
		const all = unique(
			ix
				.lookup(form)
				.map((id) => ix.rec(id))
				.filter((r) => r.pos & kind)
				.map((r) => r.lemma),
		);
		return all.length === 1 ? all : [];
	};
	const sets = others.map((r) => new Set([...p.starting(r)].flatMap((w) => word(w.slice(r.length)))));
	return p.known((w) => sets.every((s) => s.has(w.lemma))).map(lemmaOf);
}

function shared(p: Pools, ix: Index, day: Day): Partial<Game> {
	let before = "";
	const round = (c: Compound) => {
		if (c.part === before) return;
		before = c.part;
		const others: string[] = [];
		for (const r of shuffled(c.rest, day.seed)) {
			if (others.length < PARTS && !others.some((x) => take(x, 3) === take(r, 3))) others.push(r);
		}
		if (others.length < PARTS) return;
		// Other words that make a compound with every part are right too.
		const answers = unique([c.part, ...partsWith(p, ix, c, others)]);
		return { ask: others.map((r) => (c.first ? `…${r}` : `${r}…`)).join(", "), answers, lemma: c.part };
	};
	return played(
		rounds(
			deal(p.lists.compounds, day, (c) => c.part),
			4,
			round,
		),
	);
}

const NOUN_FORMS: [number, string][] = [
	[F.PAR_SG, "yksikön partitiivi"],
	[F.ILL_SG, "yksikön illatiivi"],
	[F.ESS_SG, "yksikön essiivi"],
	[F.TRA_SG, "yksikön translatiivi"],
	[F.ABE_SG, "yksikön abessiivi"],
	[F.GEN_PL, "monikon genetiivi"],
	[F.PAR_PL, "monikon partitiivi"],
	[F.ILL_PL, "monikon illatiivi"],
	[F.ELA_PL, "monikon elatiivi"],
	[F.ADE_PL, "monikon adessiivi"],
	[F.ALL_PL, "monikon allatiivi"],
];
const VERB_FORMS: [number, string][] = [
	[F.PRES_1SG, "preesens, minä"],
	[F.PAST_1SG, "imperfekti, minä"],
	[F.PAST_3PL, "imperfekti, he"],
	[F.PAST_PASS, "imperfektin passiivi"],
	[F.COND_3SG, "konditionaali, hän"],
	[F.POT_3SG, "potentiaali, hän"],
	[F.POT_PASS, "potentiaalin passiivi"],
	[F.IMP_3SG, "imperatiivi, hän"],
	[F.IMP_2PL, "imperatiivi, te"],
	[F.INF3_ILL, "3. infinitiivin illatiivi"],
	[F.PCP_PAST_ACT, "NUT-partisiippi"],
];

function inflected(p: Pools, ix: Index, day: Day): Partial<Game> {
	const seedOf = (w: string) => mix(day.seed ^ BigInt(letterSet(w)));
	const round = ({ lemma, pos }: Word) => {
		const forms = pos === VERB ? VERB_FORMS : NOUN_FORMS;
		const [f, note] = forms[Number(seedOf(lemma) % BigInt(forms.length))];
		const answers = unique(ix.byLemma(lemma).flatMap((id) => ix.allForms(id).of(f)));
		// The dictionary lacks some plurals of long words, such as "taulukoiden"
		// and "tohtoreja", and has wrong forms of "ainoa" and "hapan".
		const isLong = (lemma.match(/[aeiouyäö]+/g) ?? []).length > 2 && /[aäoöi]$/.test(lemma);
		const isUnsure = ["ainoa", "hapan"].includes(lemma) || (isLong && [F.GEN_PL, F.PAR_PL].includes(f));
		return isUnsure || !answers.length || answers.includes(lemma) ? undefined : { ask: lemma, note, answers, lemma };
	};
	const some = [
		[SUBST, 2],
		[VERB, 2],
		[ADJ, 1],
	].flatMap(([pos, n]) =>
		rounds(
			deal(
				p.common((w) => w.pos === pos),
				day,
				lemmaOf,
			),
			n,
			round,
		),
	);
	return played(sortBy(some, (r) => seedOf(r.ask)));
}

/** gap leaves out the word between stars. The other options are words of the same class in the same form. */
function gap(p: Pools, ix: Index, q: Quote, seed: bigint): Round | undefined {
	const parts = q.text.split("**");
	if (parts.length !== 3) return;
	const [before, word, after] = parts;
	const known = ix.analyse(word);
	const a = known.find((a) => norm(ix.rec(a.id).lemma) === norm(q.lemma));
	const pos = ix.posOf(q.lemma);
	const isJoined = before.endsWith("-") || /^[-\p{Alphabetic}]/u.test(after);
	const last = tokens(before).pop();
	const [next] = tokens(after);
	// The first word may be a name, and so may one after a foreign word.
	const isNamed = !last || !ix.analyse(last).length;
	if (!a || a.possessive || a.clitic || isJoined || isNamed || ![SUBST, ADJ, VERB].includes(pos) || known.length > 1) return;
	// "tuottaa" is an infinitive and a third person, so the others have to be too.
	const form = (w: Word) => {
		const all = ix.allForms(ix.byLemma(w.lemma)[0]);
		const f = all.first(a.tags[0]);
		return f !== undefined && a.tags.every((t) => all.of(t).includes(f)) ? matchCase(word, f) : undefined;
	};
	// A word that is known to stand here could be right too.
	const suits = (f: string) => p.together(last, norm(f)) || (next && p.together(norm(f), next));
	const [own] = p.common((w) => w.lemma === q.lemma);
	if (!own) return;
	const others: string[] = [];
	const fit = p.common((w) => w.pos === pos && w.lemma !== own.lemma && !isAlike(w, own));
	for (const w of draw(fit, seed, lemmaOf)) {
		const f = form(w);
		if (f && f !== word && !suits(f) && !isGrim(f) && others.push(f) === 3) break;
	}
	const ask = `${before}___${after}`;
	if (others.length < 3 || plain(ask).includes(word)) return;
	return { source: q.source, url: q.url, lemma: q.lemma, ...choice(ask, word, others, seed) };
}

function gaps(p: Pools, ix: Index, day: Day): Partial<Game> {
	return played(rounds(deal(p.lists.gaps, day, textOf), 5, (q, i) => gap(p, ix, q, mix(day.seed + BigInt(i)))));
}

/** turns gives the mode of each day. Each cycle has every mode once, and none comes twice in a row. */
export function turns(): number[] {
	const out: number[] = [];
	for (const c of range(0, CYCLES)) {
		const modes = sortBy(range(0, MODES.length), (m) => mix(mix(c + 1) + BigInt(m)));
		if (out[out.length - 1] === modes[0]) [modes[0], modes[1]] = [modes[1], modes[0]];
		out.push(...modes);
	}
	return out;
}

const DAYS = CYCLES * MODES.length;

/**
 * play makes the games of a mode from the first day up to an end, as each goes
 * by what has come before, and gives the last one for each place.
 */
export function play({ dict, lists, end }: { dict: Dict; lists: Pools["lists"]; end: number }) {
	const [ix, pools, modes] = [indexOf(dict), new Pools(lists), turns()];
	return (mode: number): Map<number, string> => {
		const [title, help, make] = MODES[mode];
		const used = new Map<string, number>();
		const out = new Map<number, string>();
		for (let day = FIRST; day < end; day++) {
			const i = day % DAYS;
			if (modes[i] !== mode) continue;
			const pass = Math.floor((day - FIRST) / DAYS);
			const game = make(pools, ix, { day, seed: mix(pass * DAYS + i + 1), mode, pass, cycle: Math.floor(i / MODES.length), used });
			out.set(i, JSON.stringify(filled(GAME, { title, help, ...game })));
		}
		return out;
	};
}

/**
 * days makes the games from a day on, one for each place that the worker takes
 * in turn. A place whose day has gone gets the game of its next one, so the
 * games never start over if the site is exported at least once in a pass.
 */
export async function days(dict: Dict, { lists }: Pools, from: number): Promise<string[]> {
	const all = await each(import.meta.url, play, { dict, lists, end: from + DAYS }, MODES.length);
	const games = new Map(all.flatMap((m) => [...m]));
	return range(0, DAYS).map((i) => games.get(i)!);
}
