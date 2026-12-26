/** Lays out hints.json: idioms and slang with what they mean, which help the translator. */

import type { Phrases } from "../../engine/src/hints.ts";
import { ADJ, SUBST, VERB, type Index } from "./engine.ts";
import type { Text } from "./etym.ts";
import { parsed, type Shared } from "./files.ts";
import { first, type Senses } from "./senses.ts";
import type { Swedish } from "./swedish.ts";
import { group, runes, short, tokens, unique } from "./text.ts";

/** LONGEST is the most characters of a meaning. */
const LONGEST = 120;
const SPOKEN = ["arkikieli", "slangi", "alatyyli", "leikkimielinen"];
/** SOMEONE are the words of a phrase that stand for others. */
const SOMEONE = /^(jo(ku|kin|nkun|nkin|takuta|takin|tain|llekulle|llekin|llakulla|llakin|ltakulta|ltakin|stakusta|stakin|stain|ssakin|honkin|nnekin|ksikin)|jkn|jku|jtk|jstk|jhk|jllek|jksta|hän(en|tä|ellä|elle|eltä|estä|essä|een)?)$/;
/** STEM is how many letters tell words of one root in Swedish. */
const STEM = 4;

const plain = (text: Text[]) => text.filter((s) => s.k !== "abbr").map((s) => s.t).join("");
const bare = (s: string) => s.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
const stems = (s: string) => tokens(s).filter((w) => w.length >= STEM).map((w) => w.slice(0, STEM));

/** figurative gives the phrases whose Swedish has none of the words that theirs have alone. */
function* figurative(ix: Index, file: Shared): Generator<[string, string]> {
	const articles = [...parsed<Swedish>(file)];
	const own = new Map<string, string[]>();
	for (const a of articles) for (const w of a.words) for (const s of a.senses) for (const stem of stems(plain(s.text))) group(own, w, stem);
	for (const { fi, sv } of articles.flatMap((a) => a.senses.flatMap((s) => s.examples))) {
		const [phrase, meaning] = [bare(plain(fi)), bare(plain(sv))];
		if (!meaning || /[!?]/.test(phrase) || tokens(phrase).length > 6) continue;
		const known = new Set(stems(meaning));
		const words = tokens(phrase).map((t) => ix.lookup(t).flatMap((id) => own.get(ix.rec(id).lemma) ?? []));
		if (words.some((w) => w.length) && !words.flat().some((s) => known.has(s))) yield [phrase, `Swedish: ${meaning}`];
	}
}

/** slang gives the words that are only spoken, with their first meaning. */
function* slang(ix: Index, senses: Senses): Generator<[string, string]> {
	const isSpoken = (id: number) => {
		const defs = senses.of(id).flatMap((w) => w.senses).filter((s) => s.kind === "def" && s.text);
		return defs.length > 0 && defs.every((s) => s.register.some((r) => SPOKEN.includes(r)));
	};
	for (const [id, { lemma, pos }] of ix.all()) {
		if ((!pos || pos & (SUBST | ADJ | VERB)) && runes(lemma) > 3 && tokens(lemma).length === 1 && [id, ...ix.byLemma(lemma)].every(isSpoken)) yield [lemma, first(senses.of(id))!.text];
	}
}

function* sayings(senses: Senses): Generator<[string, string]> {
	for (const [, ws] of senses.all()) {
		for (const i of ws.flatMap((w) => w.idioms)) {
			const meaning = [bare(i.gloss), i.en].filter(Boolean).join("; ");
			if (meaning && !i.proverb) yield [bare(i.phrase), meaning];
		}
	}
}

export function hints(ix: Index, senses: Senses, swedish: Shared): Buffer {
	const all = new Map<string, string[]>();
	for (const [phrase, meaning] of [...sayings(senses), ...figurative(ix, swedish)]) {
		for (const way of phrase.split(" / ")) {
			const words = tokens(way).filter((w) => !SOMEONE.test(w));
			if (words.length > 1 && words.at(-1) !== "kuin") group(all, words.join(" "), short(meaning, LONGEST));
		}
	}
	for (const [word, meaning] of slang(ix, senses)) group(all, word, short(meaning, LONGEST));
	const out = new Map<string, [string, string][]>();
	const isBe = (w: string) => ix.lookup(w).some((id) => ix.rec(id).lemma === "olla");
	for (const [phrase, meanings] of all) {
		const [longest] = phrase.split(" ").filter((w) => !isBe(w)).sort((a, b) => runes(b) - runes(a));
		if (!longest) continue;
		const lemmas = unique(ix.analyse(longest).map((a) => ix.rec(a.id).lemma));
		for (const lemma of lemmas.length ? lemmas : [longest]) group(out, lemma, [phrase, unique(meanings).slice(0, 2).join("; ")]);
	}
	const phrases: Phrases = Object.fromEntries(out);
	return Buffer.from(JSON.stringify(phrases));
}
