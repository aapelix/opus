/** Makes a text funny: swaps its words and adds remarks. */

import type { App } from "./app.ts";
import { agree, meant, swaps, type Swap, type Tone } from "./funny.ts";
import {
	COMMAND, DEATH, FAMILY, FORMAL, LONG, NOW, PAST, PERSON, QUESTION, RELAXED, RUDE, SELF, SHORT, STATEMENT, TRAITS, isTopic, section,
	type Hole, type Line,
} from "./lines.ts";
import { ADJ, F, NUM, PRON, formOf, isParticiple } from "./morph.ts";
import { Rng } from "./random.ts";
import { Scene, isName, sceneOf, sentences } from "./scene.ts";
import { afterFirst, hash, lowerFirst, startsUpper, trimSpace, upperFirst } from "./text.ts";
import * as lexicons from "./words.ts";

/** Asked is a text and how to make it funny: amount, tone and rude are from -2 to 2. */
export interface Asked {
	text: string;
	seed: number;
	seen: number[];
	amount: number;
	tone: number;
	rude: number;
}

/**
 * Piece is a part of the new text. Its options are what could stand there,
 * and at which one does; after the last comes the text as it was.
 */
export interface Piece {
	text: string;
	options: string[];
	at: number;
}

/** Told is a new text, and the lines used in it. */
export interface Told {
	pieces: Piece[];
	told: number[];
}

interface Pick {
	line: Line;
	/** fit says how well the line fits. */
	fit: number;
	topic?: number;
}

/** Around holds the remarks around a sentence. */
interface Around {
	intro?: Piece;
	before?: Piece;
	after?: Piece;
}

const MOST_SEEN = 400;
/** ONCE are the sections whose lines are not told again. */
const ONCE = new Set(["paluu", "ennen", "pila"]);

const plain = (text: string): Piece => ({ text, options: [], at: 0 });
const remark = (options: string[]): Piece => ({ text: "", options, at: 0 });
const clamp = (n: number) => Math.min(Math.max(n, -2), 2);

/** lowerStart puts a piece in lower case, unless it starts with an acronym. */
function lowerStart(p: Piece): void {
	const low = (s: string) => (startsUpper(afterFirst(s)) ? s : lowerFirst(s));
	p.options = p.options.map(low);
	p.text = low(p.text);
}

/** tell gives the pieces of the new text, and what was told, to be told less in the next one. */
export function tell(app: App, q: Asked): Told {
	const teller = new Teller(app, q);
	return { pieces: teller.tell(q.text), told: teller.told };
}

class Teller {
	readonly told: number[] = [];
	private app: App;
	private rng: Rng;
	private amount: number;
	/** tone is RELAXED or FORMAL, if either. */
	private tone?: number;
	private isRude: boolean;
	private isStrict: boolean;
	private lexicons: Tone;
	private used = new Set<string>();
	/** seen has how long ago each line was told. */
	private seen = new Map<number, number>();
	private topicUse = new Uint32Array(TRAITS);
	/** chosen holds the option last taken for each word. */
	private chosen = new Map<string, string>();
	private met = new Map<string, number>();
	private again = 0;

	constructor(app: App, q: Asked) {
		this.app = app;
		this.rng = new Rng(q.seed);
		this.amount = clamp(q.amount);
		q.seen.slice(0, MOST_SEEN).forEach((id, i) => {
			if (!this.seen.has(id)) this.seen.set(id, i + 1);
		});
		const tone = clamp(q.tone);
		const at = this.random(100);
		if ((tone < 0 && at < 40 - tone * 30) || (tone === 0 && at < 30)) this.tone = RELAXED;
		else if ((tone > 0 && at < 40 + tone * 30) || (tone === 0 && at >= 80)) this.tone = FORMAL;
		this.isRude = q.rude > 0 || (q.rude === 0 && this.random(5) === 0);
		this.isStrict = tone === 2;

		const lexicon = (i: number) => app.words.lexicon(i);
		const own = q.rude > 0 ? [lexicon(lexicons.RUDE)] : [];
		if (this.tone !== undefined) own.push(lexicon(this.tone === RELAXED ? lexicons.RELAXED : lexicons.FORMAL));
		const shared = lexicon(lexicons.SHARED);
		const rest = own.length ? [shared] : [];
		if (this.isRude && q.rude === 0) rest.push(lexicon(lexicons.RUDE));
		this.lexicons = { own: own.length ? own : [shared], rest, isClean: q.rude < 0 };
	}

	private random(n: number): number {
		return this.rng.below(n);
	}

	private shuffled(n: number): number[] {
		const out: number[] = [];
		for (let i = 0; i < n; i++) {
			const j = this.random(i + 1);
			out[i] = i;
			[out[i], out[j]] = [out[j], out[i]];
		}
		return out;
	}

	/** level picks by the amount asked for, the least first. */
	private level(...of: [number, number, number, number, number]): number {
		return of[this.amount + 2];
	}

	tell(text: string): Piece[] {
		const tone = [...(this.tone === undefined ? [] : [this.tone]), ...(this.isRude ? [RUDE] : [])];
		const scenes = sentences(text).map((s) => sceneOf(this.app, s, tone));
		const whole = this.gather(scenes);

		const open = [...scenes.keys()].filter((i) => scenes[i].isWhole);
		const parts: Around[] = scenes.map(() => ({}));
		if (open.length) {
			this.comment(scenes, parts, open);
			this.introduce(scenes, parts, open);
		}
		const end = open.length > 2 && this.random(4) < 1 + this.amount ? this.added("loppu", whole) : undefined;
		const out = scenes.flatMap((s, i) => this.perform(s, parts[i]));
		if (end) {
			const last = out.at(-1);
			if (last && !last.options.length) last.text = trimSpace(last.text);
			out.push(plain(scenes.some((s) => s.trail.includes("\n\n")) ? "\n\n" : " "), end);
		}
		return out.filter((p) => p.text || p.options.length);
	}

	/** gather settles what the scenes tell of each other, and makes one of them all. */
	private gather(scenes: Scene[]): Scene {
		const told = scenes.filter((s) => s.has(PAST, NOW)).length;
		if (2 * scenes.filter((s) => s.has(PAST)).length > told) for (const s of scenes) s.recall();
		if (scenes.some((s) => s.has(COMMAND))) {
			for (const s of scenes) {
				if (!s.tokens[0]?.found.some((a) => a.tags.includes(F.IMP_2SG))) continue;
				s.set(COMMAND, true);
				for (const t of [STATEMENT, PAST, NOW]) s.set(t, false);
			}
		}
		const whole = together(scenes);
		for (const s of scenes) s.set(SELF, whole.has(SELF));
		const top = Math.max(...whole.weight);
		whole.weight.forEach((n, t) => {
			if (n > 0 && n + 1 < top) whole.set(t, false);
		});
		whole.things = whole.things.filter((x) => whole.has(...x.topics));
		return whole;
	}

	/** slot gives a word for a hole and how well it fits. */
	private slot(h: Hole, s: Scene): [string, number] | undefined {
		if (h.way === "one") return [h.of[this.random(h.of.length)], 0];
		if (h.way === "number") return [String(h.from + this.random(h.to - h.from + 1)), 0];
		const cased = (w: string) => (h.isBig ? upperFirst(w) : w);
		if (h.way === "deed") {
			const w = s.deeds.length && h.form !== undefined ? this.app.ix.allForms(s.deeds[0]).first(h.form) : undefined;
			return w === undefined ? undefined : [cased(w), 2];
		}
		for (const x of s.things) {
			if (h.topic !== undefined && !x.topics.includes(h.topic)) continue;
			const w = x.forms.first(h.form);
			if (w !== undefined) return [cased(w), h.topic === undefined ? 2 : 3];
		}
	}

	private fill({ parts, holes }: Line, s: Scene): string {
		return holes.reduce((out, h, i) => out + (this.slot(h, s)?.[0] ?? "") + parts[i + 1], parts[0]);
	}

	/** suits tells whether a line goes with a scene, and how well. */
	private suits(line: Line, s: Scene): Pick | undefined {
		const { tags, holes, text } = line;
		const p: Pick = { line, fit: 0 };
		for (const [t, isWanted] of tags) {
			if (s.has(t) !== isWanted) return;
			if (!isWanted) continue;
			p.fit += isTopic(t) ? 3 : 1;
			if (isTopic(t)) p.topic = t;
		}
		if (s.text) {
			const asks = (topic: number) => tags.some(([t, isWanted]) => isWanted && t === topic);
			const isOfPeople = () => asks(PERSON) || asks(FAMILY) || holes.some((h) => h.way === "noun" && h.topic === PERSON);
			if (s.has(DEATH) && !asks(DEATH) && isOfPeople()) return;
			if (!tags.length && !holes.length && s.has(QUESTION, COMMAND)) return;
			if (text.endsWith(" mutta") && s.text.includes(" mutta ")) return;
		}
		for (const h of holes) {
			const slot = this.slot(h, s);
			if (!slot) return;
			p.fit += slot[1];
			if (h.way === "noun" && h.topic !== undefined) p.topic = h.topic;
		}
		return p;
	}

	/**
	 * picks gives the lines of a section that go with a scene: those not told
	 * before or, if there are none, those told longest ago.
	 */
	private picks(name: string, s: Scene): Pick[] {
		const fresh: Pick[] = [];
		const old: { ago: number; p: Pick }[] = [];
		for (const l of section(name)) {
			const p = this.used.has(l.text) ? undefined : this.suits(l, s);
			if (!p) continue;
			const ago = this.seen.get(hash(l.text));
			if (ago === undefined) fresh.push(p);
			else old.push({ ago, p });
		}
		if (fresh.length || ONCE.has(name)) return fresh;
		return old
			.sort((a, b) => b.ago - a.ago)
			.slice(0, Math.ceil(old.length / 2))
			.map((x) => x.p);
	}

	/** draw takes up to n lines at random, those of more weight more often. */
	private draw(ps: Pick[], n: number, weight: (p: Pick) => number): Pick[] {
		const out: Pick[] = [];
		while (out.length < n && ps.length) {
			const weights = ps.map(weight);
			let left = this.random(weights.reduce((a, b) => a + b));
			let i = 0;
			while (left >= weights[i]) left -= weights[i++];
			out.push(...ps.splice(i, 1));
		}
		return out;
	}

	private weight({ fit, topic }: Pick): number {
		return Math.floor(((1 + fit) ** 2 * 12) / (1 + 2 * (topic === undefined ? 0 : this.topicUse[topic])));
	}

	private take({ line, topic }: Pick): void {
		this.used.add(line.text);
		this.told.push(hash(line.text));
		if (topic !== undefined) this.topicUse[topic]++;
	}

	private added(name: string, s: Scene): Piece | undefined {
		const isCalm = name === "loppu" || name === "johdanto";
		const ps = this.draw(this.picks(name, s), 4, (p) => (isCalm ? 2 + p.fit : this.weight(p)));
		if (!ps.length) return;
		const options = ps.map((p) => this.fill(p.line, s));
		this.take(ps[0]);
		return remark(options);
	}

	/** comment puts remarks after the sentences that they go best with. */
	private comment(scenes: Scene[], parts: Around[], open: number[]): void {
		const n = open.length;
		let budget = Math.floor((n * this.level(0, 15, 30, 50, 80) + this.random(60)) / 100);
		if (this.amount >= 0) budget = Math.max(1, budget);
		if (this.amount < -1) return;
		const taken = new Set<number>();
		if (n >= 5 && this.amount >= 0 && this.random(7) === 0) budget -= this.gag(scenes, parts, open, taken);
		const places = open.map((i, at) => {
			const best = this.picks("jälkeen", scenes[i]).reduce((most, p) => Math.max(most, p.fit), 0);
			return { at, fit: best * 4 + this.random(8) };
		});
		for (const { at } of places.sort((a, b) => b.fit - a.fit)) {
			if (budget <= 0) break;
			if (taken.has(at) || (n > 3 && this.amount < 2 && (taken.has(at - 1) || taken.has(at + 1)))) continue;
			const i = open[at];
			let got: Piece | undefined;
			let isBefore = false;
			if (at >= 2 && this.random(4) === 0) got = this.added("paluu", recalled(scenes.slice(open[0], open[at - 1] + 1), scenes[i]));
			else if (at > 0 && this.random(5) === 0) {
				got = this.added("ennen", scenes[i]);
				isBefore = got !== undefined;
			}
			got ??= this.added("jälkeen", scenes[i]);
			if (!got) continue;
			parts[i][isBefore ? "before" : "after"] = got;
			taken.add(at);
			budget--;
		}
	}

	/** gag tells a joke in stages through the text, and gives how many more remarks than one it took. */
	private gag(scenes: Scene[], parts: Around[], open: number[], taken: Set<number>): number {
		const n = open.length;
		const from = this.random(Math.max(1, Math.floor(n / 3)));
		const first = scenes[open[from]];
		const [p] = this.draw(this.picks("pila", first), 1, (p) => this.weight(p));
		if (!p) return 0;
		const stages = this.fill(p.line, first).split(" || ");
		const more = stages.length - 1;
		if (more >= n - from) return 0;
		this.take(p);
		stages.forEach((stage, k) => {
			const at = k && from + Math.floor((k * (n - 1 - from)) / more);
			parts[open[k ? at : from]].after = remark([stage]);
			taken.add(k ? at : from);
		});
		return more;
	}

	private introduce(scenes: Scene[], parts: Around[], open: number[]): void {
		let left = Math.floor((open.length * (1 + Math.max(0, this.amount)) + this.random(6)) / 7);
		if (this.amount < 0) return;
		for (const k of this.shuffled(open.length)) {
			const i = open[k];
			if (!left) return;
			const isBusy = parts[i].before || (parts[i].after && open.length > 2);
			if (isBusy || !scenes[i].has(STATEMENT) || !scenes[i].startsPlainly()) continue;
			parts[i].intro = this.added("johdanto", scenes[i]);
			if (parts[i].intro) left--;
		}
	}

	private perform(s: Scene, { before, intro, after }: Around): Piece[] {
		const body = this.reword(s);
		const first = body.find((p) => p.text || p.options.length);
		if (intro && first && s.tokens.length && !isName(this.app.ix, s, 0)) lowerStart(first);
		const out = [plain(s.lead)];
		for (const x of [before, intro]) if (x) out.push(x, plain(" "));
		out.push(...body);
		if (after) out.push(plain(" "), after);
		out.push(plain(s.trail));
		return out;
	}

	/** reword swaps some of the words of a sentence. */
	private reword(s: Scene): Piece[] {
		const dark = s.has(DEATH) ? this.app.words.lexicon(lexicons.DARK) : undefined;
		const found = swaps(this.app, s.text, { ...this.lexicons, dark }, s.known);
		const on = this.taken(s, found);
		const out: Piece[] = [];
		let at = 0;
		found.forEach((x, i) => {
			this.keep(s, at, x.from, out);
			const k = s.tokens.findIndex((t) => t.from === x.from);
			const again = k < 0 ? undefined : this.mentioned(s, k);
			if (again) out.push(again, plain(" "));
			const option = on[i];
			if (option !== undefined) this.told.push(hash(x.options[option].key));
			out.push({ text: s.text.slice(x.from, x.to), options: x.options.map((o) => o.text), at: option ?? x.options.length });
			at = x.to;
		});
		this.keep(s, at, s.text.length, out);
		return out;
	}

	/** taken gives the option taken for each swap, if any. */
	private taken(s: Scene, found: Swap[]): (number | undefined)[] {
		const on: (number | undefined)[] = found.map(() => undefined);
		const some = this.random(2);
		const n = s.tokens.length;
		let left = this.level(some, 1, 1 + Math.floor(n / 5), 1 + Math.floor(n / 3), n);
		const isNext = (a: number, b: number) => (on[a] ?? on[b]) !== undefined && !/\P{White_Space}/u.test(s.text.slice(found[a].to, found[b].from));
		const order = this.shuffled(found.length).sort((a, b) => Number(found[a].own === 0) - Number(found[b].own === 0));
		for (const i of order) {
			const x = found[i];
			const isNear = (i > 0 && isNext(i - 1, i)) || (i + 1 < found.length && isNext(i, i + 1));
			const chosen = this.chosen.get(x.lemma);
			let at = x.options.findIndex((o) => o.key === chosen);
			if (x.dark && (at < 0 || x.isDeed)) at = this.option(x);
			else if (at < 0 && left > 0 && (this.amount > 1 || !isNear)) {
				let chance = this.level(50, 55, 65, 80, 100);
				if (!x.own && this.isStrict) chance = Math.floor(chance / 5);
				if (this.random(100) < chance) at = this.option(x);
				if (at >= 0) left--;
			}
			if (at < 0) continue;
			this.chosen.set(x.lemma, x.options[at].key);
			on[i] = at;
		}
		return on;
	}

	/** option gives the place of an option to take, or -1. */
	private option({ options, own, dark }: Swap): number {
		const isLong = (i: number) => options[i].key.split(" ").length > 3;
		const isAny = !own || dark > 0 || (!this.isStrict && this.random(3) === 0);
		const n = isAny ? options.length : own;
		const isFresh = (i: number) => (this.seen.get(hash(options[i].key)) ?? Infinity) > (isLong(i) ? 60 : 12);
		const fresh = [...options.keys()].slice(0, n).filter(isFresh);
		if (fresh.length) return fresh[this.random(fresh.length)];
		const at = this.random(n);
		return dark || (!isLong(at) && this.random(2)) ? at : -1;
	}

	/** keep passes text on as it is, but may add to a word that comes again. */
	private keep(s: Scene, at: number, to: number, out: Piece[]): void {
		if (to <= at) return;
		s.tokens.forEach((t, k) => {
			if (t.from < at || t.to > to) return;
			const again = this.mentioned(s, k);
			if (!again) return;
			out.push(plain(s.text.slice(at, t.from)), again, plain(" "));
			at = t.from;
		});
		out.push(plain(s.text.slice(at, to)));
	}

	/** mentioned gives an adjective such as "sama" for a thing that comes up again. */
	private mentioned(s: Scene, k: number): Piece | undefined {
		if (this.amount < 0) return;
		const { key, found, from } = s.tokens[k];
		const sense = meant(this.app, key, found);
		if (!sense || sense[0] === "olla" || !s.things.some((x) => x.lemma === sense[0])) return;
		const [lemma, [reading]] = sense;
		const met = (this.met.get(lemma) ?? 0) + 1;
		this.met.set(lemma, met);
		if (met < 2 || this.again >= 2 || !k || s.text.slice(s.tokens[k - 1].to, from) !== " " || !this.random(2)) return;
		const leads = (t: number) => formOf(t) === F.GEN_SG || formOf(t) === F.GEN_PL || isParticiple(formOf(t));
		const before = s.tokens[k - 1].found;
		if (reading.possessive || !before.length) return;
		if (before.some((a) => this.app.ix.rec(a.id).pos & (ADJ | PRON | NUM) || a.tags.some(leads))) return;
		const lines = section("toisto");
		const form = { id: 0, tags: reading.tags.slice(0, 1), possessive: "", clitic: "" };
		const options: string[] = [];
		for (const i of this.shuffled(lines.length)) {
			const [tag] = lines[i].tags;
			const w = !tag || tag[0] === this.tone ? agree(this.app, lines[i].text, form) : undefined;
			if (w !== undefined) options.push(w);
		}
		if (!options.length) return;
		this.again++;
		return remark(options);
	}
}

/** together makes one scene of many. */
function together(scenes: Scene[]): Scene {
	const out = new Scene();
	for (const s of scenes) {
		s.traits.forEach((yes, t) => (out.traits[t] |= yes));
		s.weight.forEach((n, t) => (out.weight[t] += n));
		out.things.push(...s.things);
		out.deeds.push(...s.deeds);
	}
	out.set(SHORT, scenes.length < 3);
	out.set(LONG, scenes.length > 5);
	return out;
}

/** recalled is what came before a scene, but told as the scene is. */
function recalled(before: Scene[], now: Scene): Scene {
	const out = together(before);
	now.traits.forEach((yes, t) => {
		if (!isTopic(t)) out.traits[t] = yes;
	});
	out.things = out.things.filter((x) => !now.things.some((y) => x.lemma === y.lemma));
	return out;
}
