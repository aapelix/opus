/** Makes up melodies. Each kind has a rhythm and a way to move of its own. */

import { pick, type Random } from "../src/ideas.ts";
import type { Kind, Style } from "./styles.ts";

/** Way is how a kind of melody goes. */
interface Way {
	/** moves are how many rungs up or down a note may go from the one before. */
	moves: number[];
	/** dense is how many of the steps have a note, and loose how many of those are off the beat. */
	dense: number;
	loose: number;
	/** most is how many steps a note may last. */
	most: number;
	/** low is the lowest key. */
	low: number;
	/** orders tell which bars are alike. */
	orders: string[];
	/** isChordy keeps to the notes of the chord, and isWhole uses all of the scale instead of five notes. */
	isChordy?: boolean;
	isWhole?: boolean;
	/** drift is how many rungs higher or lower each bar starts than the one before. */
	drift?: number[];
	/** waits is the part of each bar that goes by before the melody comes in. */
	waits?: number;
	/** graced is how many of the longer notes have a grace, if not the usual part. */
	graced?: number;
	/** isShared lets two instruments take turns. */
	isShared?: boolean;
}

const TOLD = ["abacabad", "aabaaabc", "abababac", "abcbabcd", "aabbaabc"];

const WAYS: Record<Kind, Way> = {
	hook: { moves: [-2, -1, -1, 0, 1, 1, 2], dense: 0.5, loose: 0.55, most: 6, low: 67, orders: TOLD },
	song: { moves: [-3, -2, -1, -1, 1, 1, 2, 4], dense: 0.2, loose: 0.12, most: 14, low: 64, orders: ["abacabad", "abcdabce", "abcdefgh"], isWhole: true },
	dance: { moves: [-1, -1, -1, 1, 1, 1, 2, -2], dense: 0.85, loose: 0.12, most: 2, low: 67, orders: ["ababcdcd", "aabbccdd", "abacabad"], isWhole: true },
	riff: { moves: [-3, -2, -1, 0, 0, 1, 2, 3], dense: 0.55, loose: 0.7, most: 3, low: 52, orders: ["aaaaaaab", "aaabaaab"] },
	fanfare: { moves: [-2, -1, 0, 1, 1, 2], dense: 0.42, loose: 0.2, most: 7, low: 62, orders: TOLD, isChordy: true },
	talk: { moves: [-2, -1, -1, 1, 1, 2, 3], dense: 0.5, loose: 0.45, most: 4, low: 64, orders: ["abacabad", "abcdabce"], isShared: true },
	falling: { moves: [-1, 1, -2, 2, 1], dense: 0.5, loose: 0.3, most: 5, low: 66, orders: ["aaabaaac", "aaaabbbc"], isWhole: true, drift: [0, -1, -2, -3] },
	// Two for a guitar: short answers, and long bent notes high up.
	lick: { moves: [-2, -1, -1, 1, 1, 2, -3], dense: 0.72, loose: 0.75, most: 5, low: 62, orders: ["abacabad", "abcbabcd"], waits: 0.35, graced: 0.4 },
	wail: { moves: [-2, -1, -1, 0, 1, 1, 2, 3], dense: 0.45, loose: 0.5, most: 9, low: 69, orders: ["abacabcd", "aabcaabd"], graced: 0.55 },
	// Two for films: a slow one that slides from note to note, and a broad one with leaps.
	lament: { moves: [-2, -1, -1, -1, 0, 1, 1, 2], dense: 0.2, loose: 0.25, most: 16, low: 64, orders: ["abacabad", "aabaaabc", "abcbabcd"], isWhole: true, graced: 0.7 },
	theme: { moves: [-2, -1, -1, 1, 1, 2, 3, 4, -3], dense: 0.22, loose: 0.15, most: 12, low: 62, orders: TOLD, isWhole: true },
	morse: { moves: [0, 0, 0, 0, 0, 1, -1, 2], dense: 0.7, loose: 0.6, most: 2, low: 65, orders: ["aabaaabc", "abababac"] },
};

/** GRACE is how many of the longer notes have a short one before them, when people play. */
const GRACE = 0.16;

/** Sung is a note of a melody: its key, one below it that fits, its length, and which of two instruments has it. */
export interface Sung {
	key: number;
	under: number;
	long: number;
	by: 0 | 1;
	/** grace is the key of a very short note right before it. */
	grace?: number;
}

/** Scale is a mode in a key. */
export interface Scale {
	root: number;
	steps: number[];
}

/** rowOf makes up a rhythm for a bar, with most of the notes on the beat. */
function rowOf({ bar, beat }: Style, dense: number, loose: number, from: number, random: Random): string {
	const chance = (i: number) => {
		if (i % beat === 0) return 0.35 + 0.6 * dense;
		return i % beat === Math.ceil(beat / 2) ? dense : dense * loose;
	};
	const row = Array.from({ length: bar }, (_, i) => (random() < chance(i) ? "x" : ".")).join("");
	return row.slice(from).replaceAll(".", "").length > 1 ? ".".repeat(from) + row.slice(from) : `x${".".repeat(beat - 1)}x${".".repeat(bar - beat - 1)}`;
}

/** FIVE are the steps of a scale that sound good in any order, by whether its third is low. */
const FIVE = { high: [0, 1, 2, 4, 5], low: [0, 2, 3, 4, 6] };

/** ladderOf has the keys that a melody may use, from low to high. */
function ladderOf({ root, steps }: Scale, { low, isWhole }: Way): number[] {
	const names = isWhole ? steps : FIVE[steps[2] === 3 ? "low" : "high"].map((i) => steps[i]);
	return Array.from({ length: 21 }, (_, i) => low + i).filter((key) => names.includes((key - root + 120) % 12));
}

const gapOf = (row: string, i: number) => (row.slice(i + 1).match(/^\.*/)?.[0].length ?? 0) + 1;

/** melody makes eight bars over the chords that chordAt tells. A bar of the same letter has the same tune, moved to fit its chord. */
export function melody(style: Style, kind: Kind, scale: Scale, chordAt: (step: number) => number[], random: Random, dense?: number): (Sung | undefined)[] {
	const way = WAYS[kind];
	const { bar, beat, hand = 1 } = style;
	const ladder = ladderOf(scale, { ...way, low: way.low + pick([-7, -3, 0, 0, 5], random) });
	/** busy is how many notes this melody has, compared with others of its kind. */
	const busy = 0.6 + 0.7 * random();
	const middle = Math.floor(ladder.length / 2);
	const settle = (at: number, chord: number[]) => {
		const rungs = ladder.map((_, i) => i).filter((i) => chord.some((c) => (ladder[i] - c) % 12 === 0));
		return rungs.length ? rungs.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a)) : at;
	};
	const order = pick(way.orders, random);
	const motifs = new Map<string, { row: string; moves: number[]; from: number }>();
	for (const name of order) {
		if (motifs.has(name)) continue;
		motifs.set(name, {
			row: rowOf(style, dense ?? way.dense * busy, way.loose, Math.floor((way.waits ?? 0) * bar), random),
			moves: Array.from({ length: bar }, () => pick(way.moves, random)),
			from: middle + pick([-2, -1, 0, 0, 1, 2], random),
		});
	}
	const drift = way.drift ?? [0];
	return [...order].flatMap((name, n) => {
		const { row, moves, from } = motifs.get(name)!;
		let at = from + drift[n % drift.length];
		// The last bar comes to rest.
		const last = n === order.length - 1 ? 2 * beat : bar;
		return [...row].map((c, i): Sung | undefined => {
			if (c === "." || i > last) return;
			const chord = chordAt(n * bar + i);
			const gap = i === last ? bar - i : gapOf(row, i);
			if (i) at += moves[i];
			// At either end of the ladder it turns back.
			if (at < 0) at = -at;
			if (at >= ladder.length) at = 2 * (ladder.length - 1) - at;
			if (way.isChordy || i % (2 * beat) === 0 || gap + i >= bar) at = settle(at, chord);
			const isGraced = hand >= 1 && gap >= beat && ladder[at] - ladder[at - 1] <= 2 && random() < (way.graced ?? GRACE);
			return { grace: isGraced ? ladder[at - 1] : undefined, key: ladder[at], under: ladder[settle(Math.max(0, at - 2), chord)], long: Math.min(way.most, gap), by: way.isShared && n % 2 ? 1 : 0 };
		});
	});
}
