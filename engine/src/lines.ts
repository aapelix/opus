/** The remarks that the funny texts are made with, and the topics of words. */

import lineRows from "../text/lines.txt" with { type: "text" };
import topicRows from "../text/topics.txt" with { type: "text" };
import { named } from "./morph.ts";
import { lowerFirst, spaced, startsUpper } from "./text.ts";

/** A trait is something true of a sentence. The first have names, and the rest are topics. */
const NAMED = ["kysymys", "huuto", "käsky", "mennyt", "nyt", "toteamus", "minä", "lyhyt", "pitkä", "rento", "juhlava", "törkeä"];
export const [QUESTION, SHOUT, COMMAND, PAST, NOW, STATEMENT, SELF, SHORT, LONG, RELAXED, FORMAL, RUDE] = NAMED.keys();

/** Hole is a place in a line. A noun is a thing of a topic, or any thing. */
export type Hole =
	| { way: "one"; of: string[] }
	| { way: "number"; from: number; to: number }
	| { way: "noun"; topic?: number; form: number; isBig: boolean }
	| { way: "deed"; form?: number; isBig: boolean };

export interface Line {
	text: string;
	/** tags are the traits it needs, or must not have if false, in order. */
	tags: [number, boolean][];
	/** parts are the text around the holes. */
	parts: string[];
	holes: Hole[];
}

/** Topics are those of a word, and which of them hold things. */
interface Topics {
	all: number[];
	things: number[];
}

/** sections calls f with each line of a text and the words in the head above it. */
export function sections(s: string, f: (name: string, tags: string[], text: string) => void): void {
	let head: string[] = [];
	for (const l of s.split("\n").map((l) => l.trim())) {
		if (l.startsWith("[")) head = spaced(l.slice(1, -1));
		else if (l && !l.startsWith("#")) f(head[0], head.slice(1), l);
	}
}

const names = [...NAMED];
/** traitOf gives the number of a trait. */
function traitOf(name: string): number {
	const i = names.indexOf(name);
	return i < 0 ? names.push(name) - 1 : i;
}

function hole(s: string): Hole {
	if (s.includes("|")) return { way: "one", of: s.split("|") };
	const [, from, to] = s.match(/^(\d+)-(\d+)$/) ?? [];
	if (from) return { way: "number", from: Number(from), to: Number(to) };
	const [name, form = "nom"] = s.split(":");
	const low = lowerFirst(name);
	const isBig = startsUpper(name);
	if (low === "teko") return { way: "deed", form: named(form), isBig };
	return { way: "noun", topic: low === "asia" ? undefined : traitOf(low), form: named(form) ?? named(`${form}.sg`)!, isBig };
}

const topics = new Map<string, Topics>();
/** known are the traits that are topics. */
const known = new Set<number>();
sections(topicRows, (name, tags, text) => {
	const t = traitOf(name);
	known.add(t);
	for (const w of spaced(text)) {
		const of = topics.get(w) ?? { all: [], things: [] };
		topics.set(w, of);
		if (tags.includes("asia") && !of.things.includes(t)) of.things.push(t);
		if (!of.all.includes(t)) of.all.push(t);
	}
});

const lines = new Map<string, Line[]>();
sections(lineRows, (name, tags, text) => {
	const cut = text.split(/\{(.*?)\}/);
	const line: Line = {
		text,
		tags: tags.map((t) => (t.startsWith("!") ? [traitOf(t.slice(1)), false] : [traitOf(t), true])),
		parts: cut.filter((_, i) => i % 2 === 0),
		holes: cut.filter((_, i) => i % 2).map(hole),
	};
	const same = lines.get(name);
	if (same) same.push(line);
	else lines.set(name, [line]);
});

export const [DEATH, NAME, PERSON, FAMILY] = ["kuolema", "nimi", "ihminen", "perhe"].map(traitOf);
/** TRAITS is how many traits there are. */
export const TRAITS = names.length;

export const isTopic = (t: number) => known.has(t);
export const section = (name: string): Line[] => lines.get(name) ?? [];
/** thingsOf gives the topics of a word that hold things. */
export const thingsOf = (w: string): number[] => topics.get(w)?.things ?? [];
export const topicsOf = (w: string): number[] => topics.get(w)?.all ?? [];
export const hasTopic = (w: string) => topics.has(w);
export const isNamed = (w: string) => topicsOf(w).includes(NAME);
export const isTrait = (name: string) => names.includes(name);
