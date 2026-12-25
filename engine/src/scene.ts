/** Reads a sentence for what the funny texts need to know of it. */

import type { App } from "./app.ts";
import type { Analysis, Index } from "./dict.ts";
import { NEGATIONS, certain, isInstructive, meant, toBe } from "./funny.ts";
import { COMMAND, DEATH, NOW, PAST, QUESTION, SELF, SHOUT, STATEMENT, TRAITS, hasTopic, isNamed, thingsOf, topicsOf } from "./lines.ts";
import { F, NUM, PRON, SUBST, isCommand, isFinite, isPast, isPresent, isVerb, personOf, spell, type Forms } from "./morph.ts";
import { last, norm, startsUpper, trim, unique, words } from "./text.ts";

export interface Token {
	from: number;
	to: number;
	key: string;
	found: Analysis[];
}

export interface Thing {
	lemma: string;
	topics: number[];
	forms: Forms;
}

const JOINTS = new Set("ja mutta koska että kun jos vaikka sekä tai vaan kunnes jotta eli sillä eikä enkä emmekä eivätkä".split(" "));
const GREETINGS = new Set("hei moi moikka terve heippa huomenta iltaa päivää anteeksi kiitos kiitti joo juu no hyvä hyvää rakas".split(" "));
const PLAIN_DEEDS = new Set("olla voida pitää täytyä saada tulla alkaa jäädä haluta aikoa taitaa".split(" "));
const DEADLY = new Set(
	(
		"syöpä keuhkosyöpä rintasyöpä sydänkohtaus sydäninfarkti infarkti aivoinfarkti flunssa korona influenssa kuume keuhkokuume tauti " +
		"sairaus vanhuus nälkä jano nauru häpeä tylsyys suru ikävä kylmyys kateus myrkytys vamma"
	).split(" "),
);
const PERSONS = [...NEGATIONS].slice(0, 6);

/** sentences cuts a text after each full stop and line, with the space that follows. */
export function sentences(text: string): string[] {
	const out: string[] = [];
	let from = 0;
	for (const { 0: end, index } of text.matchAll(/[\n.!?…]/g)) {
		if (index < from) continue;
		const at = index + 1;
		const [gap] = text.slice(at).match(/^\p{White_Space}*/u)!;
		const to = at + gap.length;
		const isGoingOn = (!gap && to < text.length) || /^[\p{Lowercase}\d]/u.test(text.slice(to, to + 2));
		if (end !== "\n" && !gap.includes("\n") && isGoingOn) continue;
		out.push(text.slice(from, to));
		from = to;
	}
	if (from < text.length) out.push(text.slice(from));
	return out;
}

export class Scene {
	lead = "";
	text = "";
	trail = "";
	tokens: Token[] = [];
	/** traits has a 1 for each trait of the sentence. */
	traits = new Uint8Array(TRAITS);
	things: Thing[] = [];
	deeds: number[] = [];
	isWhole = false;
	/** known are verbs whose form the other sentences tell, by where they start. */
	known = new Map<number, number>();
	/** weight counts the words of each topic. */
	weight = new Uint16Array(TRAITS);

	has(...any: number[]): boolean {
		return any.some((t) => this.traits[t]);
	}

	set(t: number, isOn: boolean): void {
		this.traits[t] = Number(isOn);
	}

	word(i: number): string {
		return this.text.slice(this.tokens[i].from, this.tokens[i].to);
	}

	/** startsPlainly is true unless it starts with a greeting or such. */
	startsPlainly(): boolean {
		const key = this.tokens[0]?.key;
		return key !== undefined && !JOINTS.has(key) && !GREETINGS.has(key);
	}

	private clause(i: number): [number, number] {
		const isBroken = (k: number) => {
			const next = this.tokens[k + 1];
			return /[,.!?;:–\n]/.test(this.text.slice(this.tokens[k].to, next.from)) || JOINTS.has(next.key);
		};
		let [from, to] = [i, i];
		while (from > 0 && !isBroken(from - 1)) from--;
		while (to + 1 < this.tokens.length && !isBroken(to)) to++;
		return [from, to + 1];
	}

	/** finite gives the finite form that word i is in, if it is the verb of its clause. */
	finite(i: number): number | undefined {
		const { from: start, key, found } = this.tokens[i];
		const told = this.known.get(start);
		if (told !== undefined) return told;
		const no = PERSONS.indexOf(key.replace(/kä$/, "").replace(/kö$/, ""));
		const plain = toBe(key) ?? (no < 0 ? undefined : F.PRES_1SG + no);
		if (plain !== undefined) return plain;
		if (i > 0 && isInstructive(this.tokens[i - 1].found, found)) return;
		const sure = certain(found);
		if (sure !== undefined) return sure;
		let out: number | undefined;
		for (const { tags } of found) {
			const form = tags.find(isFinite);
			if (form === undefined) continue;
			if (tags.includes(F.INF1)) return;
			out = form;
		}
		if (out === undefined) return;
		const [from, to] = this.clause(i);
		const isOther = ({ key, found }: Token, k: number) =>
			from + k !== i && (toBe(key) !== undefined || NEGATIONS.has(key) || certain(found) !== undefined);
		return this.tokens.slice(from, to).some(isOther) ? undefined : out;
	}

	/** isAnyFinite is true if a word from i on is the verb of its clause. */
	isAnyFinite(i: number): boolean {
		for (; i < this.tokens.length; i++) if (this.finite(i) !== undefined) return true;
		return false;
	}

	/** recall takes a verb that could be in the present or past as past. */
	recall(): void {
		this.tokens.forEach(({ from, found }, i) => {
			const f = this.finite(i);
			if (f === undefined || !isPresent(f)) return;
			const past = f + F.PAST_1SG - F.PRES_1SG;
			if (found.some((a) => a.tags.includes(f) && a.tags.includes(past))) this.known.set(from, past);
		});
	}
}

export function sceneOf(app: App, text: string, tone: number[]): Scene {
	const body = trim(text);
	const at = body ? text.indexOf(body) : text.length;
	const s = new Scene();
	[s.lead, s.text, s.trail] = [text.slice(0, at), body, text.slice(at + body.length)];
	look(app, s, tone);
	if (cause(app, s)) look(app, s, tone);
	return s;
}

function look(app: App, s: Scene, tone: number[]): void {
	const { text } = s;
	s.things = [];
	s.deeds = [];
	s.weight.fill(0);
	s.tokens = words(text).map(([from, to]) => {
		const w = text.slice(from, to);
		return { from, to, key: norm(w), found: app.ix.analyse(w) };
	});
	const end = last(text);
	s.isWhole = s.tokens.length > 1 && /^[.!?…]$/.test(end) && !/["”«»@/]/.test(text);
	s.set(QUESTION, end === "?");
	s.set(SHOUT, end === "!");
	s.tokens.forEach((_, i) => {
		for (const t of unique(topicsIn(app, s, i))) {
			s.traits[t] = 1;
			s.weight[t]++;
		}
	});
	const i = s.tokens.findIndex((_, i) => s.finite(i) !== undefined);
	const verb = i < 0 ? undefined : s.finite(i);
	if (verb !== undefined) s.set(PAST, isPast(verb));
	s.set(NOW, verb !== undefined && !s.has(PAST));
	s.set(COMMAND, isOrder(app.ix, s));
	s.set(SELF, mentionsSelf(app.ix, s));
	for (const t of tone) s.traits[t] = 1;
	s.set(STATEMENT, verb !== undefined && !s.has(QUESTION, COMMAND));
}

function isOrder(ix: Index, s: Scene): boolean {
	const [first] = s.tokens;
	if (!first || isName(ix, s, 0)) return false;
	if (s.tokens.some(({ found }) => found.length && found.every((a) => a.tags[0] === F.IMP_2PL))) return true;
	if (/^äl[äk]/.test(first.key)) return true;
	const { found } = first;
	if (!found.length || !found.every((a) => a.tags.includes(F.IMP_2SG))) return false;
	return found.every((a) => a.tags.every(isCommand)) || !s.isAnyFinite(1);
}

/** topicWord gives the word that tells the topic of an entry: itself or the end of a compound. */
function topicWord(ix: Index, id: number, lemma: string): string {
	const parts = hasTopic(lemma) ? [] : ix.parts(id);
	return parts.length > 1 ? norm(parts[parts.length - 1].lemma) : lemma;
}

/** topicsIn finds what word i is about, and notes what it does or is. */
function topicsIn(app: App, s: Scene, i: number): number[] {
	const { ix } = app;
	const { key, found } = s.tokens[i];
	if (isName(ix, s, i) || found.some((a) => ix.rec(a.id).pos & NUM)) return [];
	const own = topicsOf(key);
	if (i > 0 && isInstructive(s.tokens[i - 1].found, found)) return own;
	const sense = meant(app, key, found);
	if (!sense) return own;
	const [lemma, [{ id }]] = sense;
	const known = topicWord(ix, id, lemma);
	if (lemma !== "olla") {
		const things = thingsOf(known);
		const r = ix.rec(id);
		if (isVerb(r)) {
			if (!PLAIN_DEEDS.has(lemma)) s.deeds.push(id);
		} else if (r.pos & SUBST && things.length && !s.things.some((x) => x.lemma === lemma)) {
			s.things.push({ lemma, topics: things, forms: ix.allForms(id) });
		}
	}
	return [...own, ...topicsOf(known)];
}

export function isName(ix: Index, s: Scene, i: number): boolean {
	const { from, key, found } = s.tokens[i];
	if (!startsUpper(s.word(i))) return false;
	if (i > 0 && !/[.!?:]/.test(s.text.slice(s.tokens[i - 1].to, from))) return true;
	if (isNamed(key)) return !found.some((a) => a.tags.includes(F.IMP_2SG)) || s.isAnyFinite(i + 1);
	if (!found.length) return toBe(key) === undefined && !NEGATIONS.has(key) && !hasTopic(key) && !ix.lookup(key).length;
	return found.some((a) => isNamed(norm(ix.rec(a.id).lemma)));
}

function mentionsSelf(ix: Index, s: Scene): boolean {
	return s.tokens.some(({ found }, i) => {
		const f = s.finite(i);
		if (f !== undefined && [0, 3].includes(personOf(f)!)) return true;
		return found.some((a) => {
			const { pos, lemma } = ix.rec(a.id);
			return a.possessive === "ni" || a.possessive === "mme" || ((pos & PRON) !== 0 && (lemma === "minä" || lemma === "me"));
		});
	});
}

/**
 * cause turns what someone died of so that a saying for dying fits before it:
 * "kuoli syöpään" to "kuoli syövän takia". It reports a change.
 */
function cause(app: App, s: Scene): boolean {
	if (!s.has(DEATH)) return false;
	const { ix } = app;
	for (let i = 1; i < s.tokens.length; i++) {
		const verb = meant(app, s.tokens[i - 1].key, s.tokens[i - 1].found)?.[0];
		if (verb !== "kuolla" && verb !== "menehtyä") continue;
		const { from, to, found } = s.tokens[i];
		for (const a of found) {
			if (a.tags[0] !== F.ILL_SG) continue;
			const [tag, after] = DEADLY.has(norm(ix.rec(a.id).lemma)) ? [F.GEN_SG, " takia"] : [F.INE_SG, ""];
			const all = ix.allForms(a.id);
			const form = all.first(tag);
			if (form === undefined) continue;
			const w = spell(all, tag, form, a);
			if (w === undefined) return false;
			s.text = s.text.slice(0, from) + w + after + s.text.slice(to);
			return true;
		}
	}
	return false;
}
