/**
 * Learns to tell which sense of a word a sentence uses, from the vectors of
 * words and the examples of Wiktionary. All the maths is in 32 bits.
 */

import { plain } from "../browse.ts";
import { each } from "../each.ts";
import { isOld, type Index } from "../engine.ts";
import { kotusPos } from "../sayings.ts";
import { key, type Sense, type Wikt } from "../senses.ts";
import { norm } from "../text.ts";
import { classes, ln } from "./grammar.ts";
import { bagOf, has, type Bag, type Lemmas } from "./lemmas.ts";
import { dot, sigmoid, type Space, type Vector } from "./space.ts";

const f = Math.fround;

/** SURE is how likely a sense must be to be chosen. */
const SURE = f(0.9);
const SURE_OLD = f(0.93);
/** RARER is held against every sense but the first, and MARKED against figurative and slang ones. */
const RARER = 0.5;
const MARKED = 0.7;
/** N is how many features tell how well a sense fits. */
const N = 7;
/** FOLDS is how many models are tested, each on the examples that it has not seen. */
const FOLDS = 5;

/** Def is a definition, the entries it is under and what it can be. */
export interface Def {
	sense: Sense;
	under: number[];
	classes: number;
}

export function definitions(ix: Index, senses: Wikt[][], lemma: string): Def[] {
	const defs = new Map<string, Def>();
	for (const id of ix.byLemma(lemma)) {
		const entry = classes(ix.rec(id).pos);
		for (const w of senses[id]) {
			const own = classes(kotusPos(w.pos));
			for (const sense of w.senses.filter((s) => s.kind === "def")) {
				const d = defs.get(sense.text) ?? { sense, under: [], classes: 0 };
				d.under.push(id);
				d.classes |= own & entry || own || entry;
				defs.set(sense.text, d);
			}
		}
	}
	return [...defs.values()];
}

/** Meaning is what a sense is compared by. */
export interface Meaning {
	key: string;
	gloss: Bag;
	examples: Bag;
	allVec: Vector;
	glossVec: Vector;
	examplesVec: Vector;
	isMarked: boolean;
}

/** Context is the words of a text, and those next to the word looked at. */
export interface Context {
	bag: Bag;
	vec: Vector;
	near: Vector;
}

type Features = number[];

/** Known is an example of a word whose sense is known: x has the features of each sense. */
interface Known {
	lemma: number;
	x: Features[];
	right: number;
}

/** Judge compares texts with senses. */
export class Judge {
	readonly space: Space;
	readonly lemmas: Lemmas;

	constructor(space: Space, lemmas: Lemmas) {
		this.space = space;
		this.lemmas = lemmas;
	}

	context(target: number, text: string): Context {
		const bag = this.lemmas.bag(text);
		return { bag, vec: this.space.mean(bag, target), near: this.space.mean(this.lemmas.near(target, text), target) };
	}

	contextOf(target: number, bag: Bag): Context {
		const vec = this.space.mean(bag, target);
		return { bag, vec, near: vec };
	}

	/** meaning leaves out the example that is to be guessed. */
	meaning(target: number, s: Sense, without = -1): Meaning {
		const mean = (bag: Bag) => this.space.mean(bag, target);
		const gloss = this.lemmas.bag(`${s.text} ${s.domain.join(" ")}`);
		const out = s.examples[without]?.text;
		const examples = bagOf(s.examples.filter((x) => x.text !== out).flatMap((x) => this.lemmas.bag(plain(x.text))));
		return {
			key: key(s.text),
			gloss,
			examples,
			allVec: mean(bagOf([...gloss, ...examples])),
			glossVec: mean(gloss),
			examplesVec: mean(examples),
			isMarked: s.figurative || s.register.length > 0,
		};
	}

	features(c: Context, m: Meaning, target: number): Features {
		const { rare, of } = this.space;
		const shared = (own: Bag) => {
			let s = 0;
			for (const w of c.bag) if (w !== target && has(own, w)) s = f(s + rare[w]);
			return f(Math.min(s, 15) / 10);
		};
		const telling = (v: Bag) => v.filter((w) => w !== target && this.space.tells(w)).map((w) => of[w]);
		const own = [...telling(m.gloss), ...telling(m.examples)];
		const like = telling(c.bag).map((v) => own.reduce((best, x) => Math.max(best, dot(v, x)), 0));
		const [a = 0, b = 0, d = 0] = like.sort((a, b) => b - a);
		return [
			dot(c.vec, m.allVec),
			dot(c.vec, m.glossVec),
			dot(c.vec, m.examplesVec),
			dot(c.near, m.allVec),
			shared(m.gloss),
			shared(m.examples),
			f(f(f(a + b) + d) / 3),
		];
	}

	/** known has the examples of Wiktionary, whose sense is known. */
	known(senses: Wikt[][]): Known[] {
		const { ix } = this.lemmas;
		const done = new Set<string>();
		const out: Known[] = [];
		for (const [id, { lemma, source }] of ix.all()) {
			const isDone = done.has(norm(lemma));
			done.add(norm(lemma));
			const defs = isDone || isOld(source) ? [] : definitions(ix, senses, lemma);
			if (defs.length < 2) continue;
			// The others leave one out too, so that the right one does not stand
			// out by having fewer.
			const others = defs.map((d) => this.meaning(id, d.sense, Math.floor(d.sense.examples.length / 2)));
			for (const [right, { sense }] of defs.entries()) {
				for (const [k, x] of sense.examples.entries()) {
					const all = others.with(right, this.meaning(id, sense, k));
					const c = this.context(id, plain(x.text));
					out.push({ lemma: id, x: all.map((m) => this.features(c, m, id)), right });
				}
			}
		}
		return out;
	}
}

function weigh(a: Features, b: Features): number {
	let s = 0;
	for (let d = 0; d < N; d++) s = f(s + f(a[d] * b[d]));
	return s;
}

function chances(w: Features, x: Features[], against: number[]): number[] {
	const s = x.map((of, i) => f(weigh(of, w) - (against[i] ?? 0)));
	const top = Math.max(...s);
	const all = s.map((v) => f(Math.exp(f(v - top))));
	const total = all.reduce((a, b) => f(a + b), 0);
	return all.map((v) => f(v / total));
}

/** guess gives the likeliest sense and what tells how sure it is. */
function guess(w: Features, x: Features[], against: number[]): [number, Features] {
	const p = chances(w, x, against);
	const i = p.lastIndexOf(Math.max(...p));
	const next = Math.max(f(1e-6), ...p.filter((_, k) => k !== i));
	return [i, [1, Math.min(ln(f(p[i] / next)), 8), p[i], x[i][0], f(x[i][4] + x[i][5]), x[i][6], ln(p.length)]];
}

const zeros = (): Features => Array(N).fill(0);

/** Adam takes steps towards the best weights. */
class Adam {
	private m = zeros();
	private v = zeros();
	private left = [1, 1];

	step(w: Features, g: Features): void {
		this.left = [f(this.left[0] * f(0.9)), f(this.left[1] * f(0.99))];
		for (let d = 0; d < N; d++) {
			this.m[d] = f(f(f(0.9) * this.m[d]) + f(f(0.1) * g[d]));
			this.v[d] = f(f(f(0.99) * this.v[d]) + f(f(f(0.01) * g[d]) * g[d]));
			const a = f(this.m[d] / f(1 - this.left[0]));
			const b = f(this.v[d] / f(1 - this.left[1]));
			w[d] = f(w[d] + f(f(f(0.05) * a) / f(f(Math.sqrt(b)) + f(1e-8))));
		}
	}
}

/** nudge adds to g how far off a guess was, e, for what it was guessed by. */
function nudge(g: Features, e: number, x: Features, n: number): void {
	for (let d = 0; d < N; d++) g[d] = f(g[d] + f(f(e * x[d]) / n));
}

/** Weights weigh the features, and then how far to trust the best guess. */
interface Weights {
	weights: Features;
	trust: Features;
}

const foldOf = (k: Known) => (Math.imul(k.lemma, 2_654_435_761) >>> 16) % FOLDS;

/** train learns from all examples but those of a fold. */
export function train(all: Known[]) {
	return (fold: number): Weights => {
		const known = all.filter((k) => foldOf(k) !== fold);
		const n = known.length;
		const weights = zeros();
		let adam = new Adam();
		for (let i = 0; i < 400; i++) {
			const g = zeros();
			for (const k of known) for (const [j, p] of chances(weights, k.x, []).entries()) nudge(g, f(Number(j === k.right) - p), k.x[j], n);
			adam.step(
				weights,
				g.map((x, d) => f(x - f(f(1e-4) * weights[d]))),
			);
		}
		const guesses = known.map((k): [Features, number] => {
			const [i, x] = guess(weights, k.x, []);
			return [x, Number(i === k.right)];
		});
		const trust = zeros();
		adam = new Adam();
		for (let i = 0; i < 600; i++) {
			const g = zeros();
			for (const [x, y] of guesses) nudge(g, f(y - sigmoid(weigh(x, trust))), x, n);
			adam.step(trust, g);
		}
		return { weights, trust };
	};
}

export class Model {
	private w: Weights;

	constructor(w: Weights) {
		this.w = w;
	}

	/** learn also tests the model on examples it has not seen. */
	static async learn(judge: Judge, senses: Wikt[][]): Promise<[Model, string]> {
		const all = judge.known(senses);
		const models = (await each(import.meta.url, train, all, FOLDS + 1)).map((w) => new Model(w));
		const tested = all.map((k) => {
			const [i, p] = models[foldOf(k)].best(k.x, []);
			return { p, isRight: i === k.right };
		});
		const share = (n: number, of: number) => f(f(100 * n) / of);
		const chance = all.reduce((s, k) => f(s + f(1 / k.x.length)), 0);
		let report = `sense test on ${all.length} Wiktionary examples: guessing ${share(chance, all.length).toFixed(1)} %`;
		const levels: [string, number][] = [
			["best guess for all", 0],
			["sure", SURE],
			["sure, old text", SURE_OLD],
		];
		for (const [name, least] of levels) {
			const some = tested.filter((x) => x.p >= least);
			const right = share(some.filter((x) => x.isRight).length, some.length).toFixed(1);
			report += `\n  ${name}: ${right} % right, ${share(some.length, all.length).toFixed(0)} % of examples`;
		}
		return [models[FOLDS], report];
	}

	private best(x: Features[], against: number[]): [number, number] {
		const [i, t] = guess(this.w.weights, x, against);
		return [i, sigmoid(weigh(t, this.w.trust))];
	}

	/** choose gives the sense that c uses, if it is sure. The article that c is from must not speak against it. */
	choose(judge: Judge, all: Meaning[], c: Context, article: Context | undefined, target: number, isModern: boolean): [number, number] | undefined {
		const of = (c: Context) => all.map((m) => judge.features(c, m, target));
		const x = of(c);
		const against = all.map((m, i) => f((i > 0 ? RARER : 0) + (isModern && m.isMarked ? f(MARKED) : 0)));
		const [[i, p], [j, q]] = [this.best(x, against), this.best(x, [])];
		const sure = Math.min(p, q);
		if (i !== j || sure < (isModern ? SURE : SURE_OLD)) return;
		if (article && chances(this.w.weights, of(article), [])[i] < f(1 / all.length)) return;
		return [i, sure];
	}
}
