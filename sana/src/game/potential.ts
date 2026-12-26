/** Turns "Hän ehkä tulee." to "Hän tullee." for the game. It takes only sentences that have one good answer. */

import { MAYBE, MIGHT, NOT, SURE, Sentence, mightOf, potential as change } from "../../../engine/src/edit.ts";
import { F, SUBST, isFinite, type Index } from "../engine.ts";

/** NAMES are names that the dictionary knows as other words. */
const NAMES = ["tom", "ken", "jumala"];
/** UNFIT are words that start a clause, which needs a comma, tell a habit, or forbid. */
const UNFIT = [
	...["että", "ettei", "etten", "mitä", "mikä", "joka", "jotka", "jossa", "jota", "kun", "jos", "koska", "vaikka", "kuka", "missä"],
	...["aina", "usein", "älä", "älkää", "älköön", "älkööt", "älkäämme"],
];
const OWNER = ["minun", "sinun", "hänen", "meidän", "teidän", "heidän"];

/** read takes a plain sentence apart. */
function read(ix: Index, text: string): Sentence | undefined {
	if (!/^[\p{Alphabetic} -]*\.$/u.test(text)) return;
	const s = Sentence.read(ix, text);
	// "Meidän puolue" is spoken Finnish for "meidän puolueemme".
	const isUnowned = (w: string) => w === "kanssa" || ix.analyse(w).some((a) => !a.possessive && ix.posOf(ix.rec(a.id).lemma) === SUBST);
	const isOdd = s?.words.some((w, i) => UNFIT.includes(w.text) || (i > 0 && OWNER.includes(s.words[i - 1].text) && isUnowned(w.text)));
	return isOdd ? undefined : s;
}

/** potential gives the ways to say a sentence in the potential mood. */
export function potential(ix: Index, text: string): string[] | undefined {
	const s = read(ix, text);
	const made = s && (s.has(MAYBE) || mightOf(s)) ? change(s) : undefined;
	return made && s!.put(made);
}

/** doubt adds a word such as "ehkä" or "saattaa" to a sentence that is sure. */
export function doubt(ix: Index, text: string, way: bigint): string | undefined {
	const s = read(ix, text);
	if (!s?.verb || s.has([...NOT, ...SURE])) return;
	const { word, id, f, clitic } = s.verb;
	// "Tuuli" can be a verb too.
	if (s.words.some((w) => w !== word && w.readings.some((r) => isFinite(r.f) && !r.clitic))) return;
	// People know what they do themselves.
	if (clitic || !isFinite(f) || f > F.PAST_PASS || [F.PRES_1SG, F.PRES_1PL, F.PAST_1SG, F.PAST_1PL].includes(f)) return;
	if (way % 2n === 0n) return s.put(new Map([[word, [`${s.might(MIGHT[(way / 2n) % 4n === 3n ? 1 : 0], f)[0]} ${s.texts(id, F.INF1)[0]}`]]]))[0];
	const first = s.words[0];
	const adverb = MAYBE[Number((way / 6n) % BigInt(MAYBE.length))];
	const isFirst = (way / 2n) % 3n === 0n && !first.readings.some((r) => NAMES.includes(s.lemma(r.id)));
	const isLast = word === s.words.at(-1);
	const [at, said] = isFirst ? [first, `${adverb} ${first.text}`] : [word, isLast ? `${adverb} ${word.text}` : `${word.text} ${adverb}`];
	return s.put(new Map([[at, [said]]]))[0];
}
