/** Makes up the tunes: only notes, which music.ts plays. */

import { pick, shuffled, type Random } from "../src/ideas.ts";
import { crossed } from "./cross.ts";
import { formOf, type Section } from "./form.ts";
import { played } from "./hand.ts";
import { melody, type Scale, type Sung } from "./melody.ts";
import { MODES, type Drum, type Groove, type Instrument, type Style } from "./styles.ts";

export type Part = "drums" | "extras" | "bass" | "stab" | "pad" | "arp" | "lead" | "second" | "riff" | "solo" | "drone" | "rise";

export interface Note {
	part: Part;
	/** sound is what plays it. */
	sound: Drum | Instrument | "wind";
	/** keys are numbers of MIDI, where 60 is the middle C. A drum has none, or what it is tuned to. */
	keys: number[];
	/** long is in steps. */
	long: number;
	loud: number;
	/** late is how many seconds after its step it starts. */
	late?: number;
	/** isUp has a chord strummed from the high end. */
	isUp?: boolean;
	/** grace is the key of a very short note right before it. */
	grace?: number;
}

export interface Tune {
	style: Style;
	/** tempo is in beats a minute. */
	tempo: number;
	/** steps have the notes that start at each. */
	steps: Note[][];
}

/** PHRASE is how many bars a melody takes. */
const PHRASE = 8;
/** LONG is about how many minutes a tune takes. */
const LONG = 1.1;
/** ARPS are the orders in which the notes of a chord may come. */
const ARPS = [[0, 1, 2, 3, 2, 1], [0, 2, 1, 3], [3, 2, 1, 0], [0, 1, 2], [0, 2, 1, 2], [0, 3, 1, 3, 2, 3], [0, 1, 2, 3, 4, 3, 2, 1]];
const LOUD: Record<string, number> = { x: 1, o: 0.45, h: 1, l: 1 };
/** SKINS are the keys of the high and the low sound of what comes in two. */
const SKINS: Partial<Record<Drum, [number, number]>> = { conga: [67, 60], agogo: [79, 72], tom: [62, 53], bigtom: [60, 50], taiko: [51, 44], frame: [66, 56] };

/** chordOf reads a chord such as 5, 5! with its third made high, or 5b with its seventh made low. A plain one has its root again and no seventh. */
function chordOf(name: string, { root, steps }: Scale, isPlain?: boolean): number[] {
	const from = Number(name[0]) - 1;
	const keys = [0, 2, 4, 6].map((n) => root + steps[(from + n) % 7] + 12 * Math.floor((from + n) / 7));
	if (name.endsWith("!") && keys[1] - keys[0] === 3) keys[1]++;
	if (name.endsWith("b")) keys[3] = keys[0] + 10;
	if (isPlain) keys[3] = keys[0] + 12;
	return keys;
}

/** Plan is what a tune has picked from its style, the same from start to end. */
interface Plan {
	style: Style;
	/** lift is how far the other key is. */
	lift: number;
	grooves: Groove[];
	/** snare is what the fills are played with. */
	snare: Drum;
	tom: Drum;
	extras: [Drum, string][];
	bass: string[];
	stab: string[];
	arp: { order: number[]; every: number };
	voices: Record<"bass" | "stab" | "pad" | "arp" | "drone" | "lead" | "other", Instrument>;
	/** chords and tunes are those of the verse, the chorus and the bridge. */
	chords: ((step: number) => number[])[];
	tunes: (Sung | undefined)[][];
	solo: (Sung | undefined)[];
	/** high is the lowest key of the chords. */
	high: number;
	/** home is the chord of the key, where the bass may stay. */
	home: number[];
}

function planOf(style: Style, random: Random): Plan {
	const one = <T>(from: readonly T[]) => pick(from, random);
	const mode = one(style.modes);
	const { steps, roots } = MODES[mode];
	const nth = Math.floor(random() * 3);
	const scale = { root: roots[nth], steps };
	const other = nth === 1 ? one([0, 2]) : 1;
	const slow = one([1, 1, 1, 2]);
	const chords = shuffled(style.chords?.[mode] ?? MODES[mode].chords, random).slice(0, 3).map((names) => {
		const bars = names.split(" ").map((bar) => bar.split("/").map((name) => chordOf(name, scale, style.isPlain)));
		/** pace is how many bars a bar of the chords takes. */
		const pace = bars.length > PHRASE / 2 ? 1 : slow;
		return (step: number) => {
			const at = step / style.bar / pace;
			const bar = bars[Math.floor(at) % bars.length];
			return bar[Math.floor((at % 1) * bar.length)];
		};
	});
	const kinds = shuffled(style.kinds, random);
	const grooves = shuffled(style.grooves, random);
	const [lead, second = lead] = shuffled(style.leads, random);
	return {
		style,
		lift: ((roots[other] - roots[nth] + 17) % 12) - 5,
		grooves,
		snare: SNARES.find((drum) => drum in grooves[0]) ?? "block",
		tom: (["bigtom", "taiko"] as const).find((drum) => grooves.some((groove) => groove[drum])) ?? "tom",
		extras: shuffled(style.extras, random).slice(0, one([1, 2])),
		bass: shuffled(style.bass, random),
		stab: shuffled(style.stab, random),
		arp: { order: one(ARPS), every: one([1, 2, 2]) },
		voices: { bass: one(style.basses), stab: one(style.keys), pad: one(style.pads), arp: one(style.arps), drone: one(style.drones ?? style.pads), lead, other: second },
		chords,
		tunes: chords.map((chordAt, i) => melody(style, kinds[i % kinds.length], scale, chordAt, random)),
		solo: style.isRock ? melody(style, "wail", scale, chords[1], random) : melody(style, "dance", scale, chords[1], random, 0.75),
		high: one([52, 55, 59]),
		home: chordOf("1", scale, true),
	};
}

/** GRIPPED hold low chords with a grip of the style. The guitars may be damped with the hand. */
const GRIPPED: Instrument[] = ["crunch", "acoustic", "twelve", "braam"];

/** gripOf gives the keys of a chord on a guitar. A boogie goes from the fifth to the sixth and back on every other beat. */
function gripOf(chord: number[], grip: Style["grip"], isOdd: boolean): number[] {
	const root = 40 + ((chord[0] - 40 + 120) % 12);
	const [third, fifth] = [chord[1] - chord[0], chord[2] - chord[0]];
	if (grip === "boogie") return [root, root + (isOdd ? 9 : 7)];
	return grip === "power" ? [root, root + fifth, root + 12] : [root, root + fifth, root + 12, root + 12 + third, root + 12 + fifth];
}

/** bassKey gives the key of a letter in a row of the bass. */
function bassKey(c: string, chord: number[], next: number[]): number {
	const low = (n: number) => 31 + ((n - 31 + 120) % 12);
	const root = low(chord[0]);
	// It comes from just below the next chord, or if that is the same, from its fifth.
	if (c === "a") return chord[0] === next[0] ? root + (root < 36 ? 7 : -5) : low(next[0]) - 1;
	return root + (c === "8" ? 12 : c === "7" ? chord[3] - chord[0] : c === "5" ? chord[2] - chord[0] : c === "3" ? chord[1] - chord[0] : 0);
}

const audible = (key: number) => (key < 30 ? key + 12 : key);

/** voicing puts a chord in one octave from a key up, so that the next one is near, from low to high. */
const voicing = (chord: number[], from: number) => [...new Set(chord.map((n) => from + ((n - from + 120) % 12)))].sort((a, b) => a - b);

const gapOf = (row: string, i: number) => (row.slice(i + 1).match(/^\.*/)?.[0].length ?? 0) + 1;

/** SNARES are the drums that may play a fill. */
const SNARES: Drum[] = ["snare", "crack", "fat", "gate", "march", "snare8", "clap", "snap", "conga", "rim", "taiko"];

type Fill = (left: number, beat: number) => [Drum, number, number?][];
/** FILLS tell what to hit when so many steps are left of a section. */
const FILLS: Record<string, Fill> = {
	roll: (left, beat) => (left <= beat || left % 2 === 0 ? [["snare", 1 - left / 14]] : []),
	toms: (left, beat) => (left % 2 === 0 || left < beat ? [["tom", 1, 52 + left]] : []),
	pairs: (left) => [left % 4 < 2 ? ["snare", 0.9] : ["tom", 1, 50 + left]],
	gap: (left) => (left === 2 || left === 1 ? [["snare", 0.8]] : []),
	claps: (left, beat) => (left % beat === beat - 1 || left < 3 ? [["clap", 1]] : []),
};

/** drumsAt gives the drums of a step, where left is how many steps the section still has. */
function drumsAt({ grooves, style, snare, tom }: Plan, { groove, without, isHalf, isOut }: Section, i: number, left: number, fill?: Fill, isLoud?: boolean): Note[] {
	const notes: Note[] = [];
	const hit = (sound: Drum, loud: number, key?: number) => notes.push({ part: "drums", sound, keys: key ? [key] : [], long: 1, loud });
	if (!i && isLoud) hit("crash", 0.8);
	if (fill && !isOut && left <= 2 * style.beat) {
		for (const [drum, loud, key] of fill(left, style.beat)) hit(drum === "snare" ? snare : drum === "tom" ? tom : drum, loud, key);
		return notes;
	}
	// At half the speed, a bar of the drums takes two.
	if (isHalf && i % 2) return notes;
	const at = isHalf ? i / 2 : i;
	const rows = Object.entries(grooves[groove % grooves.length]) as [Drum, string][];
	for (const [n, [drum, row]] of rows.entries()) {
		if (n === without && rows.length > 2) continue;
		const c = row[at % row.length];
		if (c !== ".") hit(drum, LOUD[c], SKINS[drum]?.[c === "l" ? 1 : 0]);
	}
	return notes;
}

/** riseAt gives the drums and the wind that lead to the next section. */
function riseAt({ snare, style: { beat, bar } }: Plan, i: number, all: number): Note[] {
	const notes: Note[] = [];
	const left = all - i;
	if (!i) notes.push({ part: "rise", sound: "wind", keys: [], long: all, loud: 1 });
	const every = left <= bar / 2 ? 1 : left <= bar ? 2 : beat;
	if (left <= 2 * bar && left % every === 0) notes.push({ part: "rise", sound: snare, keys: [], long: 1, loud: 0.15 + (i / all) * 0.55 });
	return notes;
}

/** sectionOf writes a section, step by step. */
function sectionOf(plan: Plan, section: Section, before: Section | undefined, random: Random): Note[][] {
	const { bars, parts, song, isRising, isStopped, isSwapped, isLifted, swell = [1, 1] } = section;
	const { style, voices, extras, arp, high } = plan;
	const { bar, beat } = style;
	const has = new Set(parts);
	const chordAt = plan.chords[parts.includes("solo") ? 1 : song];
	const tune = plan.tunes[song];
	const [bass, stab] = [plan.bass[song % plan.bass.length], plan.stab[song % plan.stab.length]];
	const fill = !style.isQuiet && random() < 0.75 ? FILLS[pick(style.isClub ? ["roll", "toms", "gap", "claps"] : style.isRock ? ["roll", "toms", "gap", "pairs", "pairs"] : ["roll", "toms", "gap"], random)] : undefined;
	const leads = isSwapped ? [voices.other, voices.lead] : [voices.lead, voices.other];
	const lift = isLifted ? plan.lift : 0;
	const all = bars * bar;
	// The fewer play without the drums, the louder each is.
	const alone = has.has("drums") ? 1 : Math.max(1.2, (style.isQuiet ? 1.6 : 3) / parts.length);
	const isLoud = !style.isQuiet && song === 1 && !isStopped;
	// Half of the time the second half of a section has more than the first.
	const late = bars === PHRASE && random() < 0.5 ? pick(parts.filter((part) => ["stab", "arp", "pad", "extras", "second"].includes(part)), random) : undefined;

	return Array.from({ length: all }, (_, i) => {
		const at = i % bar;
		const chord = chordAt(i);
		const isNew = !at || chord !== chordAt(i - 1);
		const notes: Note[] = [];
		const add = (part: Part, sound: Note["sound"], keys: number[], long: number, loud = 1, grace?: number) => {
			if (!has.has(part) || (part === late && i < all / 2)) return;
			const moved = keys.map((key) => key + lift);
			// The bass stays where it can still be heard.
			notes.push({ part, sound, keys: part === "extras" ? keys : part === "bass" ? moved.map(audible) : moved, long, loud: part === "bass" ? loud : loud * alone, grace: grace && grace + lift });
		};
		if (before?.isRising && !i && !style.isQuiet) notes.push({ part: "drums", sound: "impact", keys: [], long: bar, loud: 1 });
		if (has.has("drums") && (!isStopped || !at)) notes.push(...drumsAt(plan, section, i, all - i, isStopped ? undefined : fill, isLoud));
		if (isRising) notes.push(...riseAt(plan, i, all));
		for (const [drum, row] of extras) {
			const c = row[i % row.length];
			if (c !== "." && !isStopped) add("extras", drum, SKINS[drum] ? [SKINS[drum][c === "l" ? 1 : 0]] : [], 1, 1.5 * LOUD[c]);
		}
		const isBand = !isStopped || !at;
		const [low, next] = style.isPedal && song !== 1 ? [plan.home, plan.home] : [chord, chordAt(i + bar)];
		if (bass[at] !== "." && isBand) add("bass", voices.bass, [bassKey(bass[at], low, next)], Math.min(style.isFilm ? bar : 3 * (style.isQuiet ? 2 : 1), gapOf(bass, at)));
		const isHit = isStopped ? !at : stab[at] === "x";
		if (GRIPPED.includes(voices.stab)) {
			const keys = gripOf(chord, style.grip, Math.floor(at / beat) % 2 === 1);
			if (isHit) add("stab", voices.stab, keys, isStopped ? bar / 2 : gapOf(stab, at));
			else if (stab[at] === "o" && !isStopped) add("stab", voices.stab, keys.slice(0, 2), 0.6, 0.5);
		} else if (isHit) add("stab", voices.stab, voicing(chord.slice(1), high), 1.6);
		if (i % (2 * bar) === 0) add("drone", voices.drone, gripOf(plan.home, "power", false).slice(0, 2), Math.min(2 * bar, all - i));
		if (isNew) add("pad", voices.pad, voicing(chord, high), chordAt(i + bar / 2) === chord ? bar : bar / 2);
		if (i % arp.every === 0) {
			const n = arp.order[(i / arp.every) % arp.order.length];
			const rungs = voicing(chord, high);
			add("arp", voices.arp, [12 + rungs[n % rungs.length] + 12 * Math.floor(n / rungs.length)], arp.every, at % beat ? 0.7 : 1);
		}
		const now = tune[i % tune.length];
		if (now) {
			add("lead", leads[now.by], [now.key], now.long, i % beat ? 0.8 : 1, now.grace);
			add("second", leads[1 - now.by], [now.under], now.long, 0.6);
		}
		// The riff answers in the gaps that the melody leaves at the end of every other bar.
		const isGap = Math.floor(i / bar) % 2 === 1 && at >= bar / 2 && at % 2 === 1 && !now && !tune[(i + 1) % tune.length];
		const answer = voicing(chord, 60);
		if (isGap) add("riff", leads[1], [12 + answer[((bar - at) >> 1) % answer.length]], 1);
		const run = plan.solo[i % plan.solo.length];
		if (run) add("solo", leads[1], [run.key], run.long, i % beat ? 0.75 : 1, run.grace);
		const force = swell[0] + ((swell[1] - swell[0]) * i) / all;
		return notes.map((note) => ({ ...note, loud: note.loud * force }));
	});
}

/** closing is a last hit and a bar of rest, so that the next tune is another one. */
function closing({ chords, voices, style, high }: Plan, lift: number): Note[][] {
	const chord = chords[0](0);
	const hit: Note[] = [
		{ part: "bass", sound: voices.bass, keys: [audible(bassKey("1", chord, chord) + lift)], long: 6, loud: 1 },
		{ part: "stab", sound: voices.stab, keys: (GRIPPED.includes(voices.stab) ? gripOf(chord, "power", false) : voicing(chord.slice(0, 3), high)).map((key) => key + lift), long: 6, loud: 1.2 },
	];
	if (style.isFilm) hit.push({ part: "drums", sound: "doom", keys: [], long: 1, loud: 1 }, { part: "pad", sound: voices.pad, keys: voicing(chord, high).map((key) => key + lift), long: 8, loud: 1 });
	else if (!style.isQuiet) hit.push({ part: "drums", sound: "crash", keys: [], long: 8, loud: 0.9 }, { part: "drums", sound: "kick", keys: [], long: 1, loud: 1 });
	return Array.from({ length: style.bar }, (_, i) => (i ? [] : hit));
}

/** compose makes up a tune in a style. */
export function compose(own: Style, random: Random): Tune {
	const style = crossed(own, random);
	const plan = planOf(style, random);
	const [slow, fast] = style.tempo;
	const tempo = Math.round(slow + (fast - slow) * random());
	const form = formOf(style, (LONG * tempo * style.beat) / style.bar, random);
	const steps = form.flatMap((section, i) => sectionOf(plan, section, form[i - 1], random));
	const end = closing(plan, form.at(-1)!.isLifted ? plan.lift : 0);
	return { style, tempo, steps: played([...steps, ...end], style, random) };
}
