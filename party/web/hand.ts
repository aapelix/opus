/** Lets people play a tune: nobody is quite on the beat, nor hits every note as hard. */

import type { Random } from "../src/ideas.ts";
import type { Style } from "./styles.ts";
import type { Note, Part } from "./tune.ts";

/** FEEL tells how many milliseconds late each player is, and how many they stray from that. */
const FEEL: Record<Part, [number, number]> = {
	drums: [7, 4], extras: [8, 8], bass: [10, 5], stab: [11, 8], pad: [9, 10], arp: [10, 7],
	lead: [15, 10], second: [19, 11], riff: [14, 9], solo: [17, 11], drone: [0, 10], rise: [0, 0],
};
/** LIGHT are the drums that keep the time, and are the hardest on the beat. */
const LIGHT: Note["sound"][] = ["hat", "ride", "shaker", "tambourine", "conga", "guiro", "brush", "block", "frame"];
const TUNES: Part[] = ["lead", "second", "solo"];

/** played makes the steps of a tune sound as if a band played them. */
export function played(steps: Note[][], { bar, beat, hand = 1 }: Style, random: Random): Note[][] {
	if (!hand) return steps;
	/** sway is from -1 to 1, most often near 0. */
	const sway = () => random() + random() - 1;
	const drifts = new Map<Part, number>();
	return steps.map((notes, i) => {
		const at = i % beat;
		const accent = !at ? 1 : at === Math.ceil(beat / 2) ? 0.82 : 0.64;
		// A melody grows and fades in four bars.
		const swell = 0.88 + 0.24 * Math.sin((Math.PI * i) / (4 * bar) % Math.PI);
		// A player who is late stays late for a while.
		for (const part of new Set(notes.map((note) => note.part))) drifts.set(part, 0.6 * (drifts.get(part) ?? 0) + 0.7 * sway());
		return notes.map((note) => {
			const { part, sound, loud } = note;
			if (part === "rise") return note;
			const [late, stray] = FEEL[part];
			const shape = LIGHT.includes(sound) ? accent : TUNES.includes(part) ? swell : 1;
			return {
				...note,
				loud: loud * (1 + (shape - 1) * Math.min(1, hand)) * (1 + 0.14 * hand * sway()),
				late: Math.max(0, late + stray * (drifts.get(part)! + 0.3 * sway())) * hand / 1000,
				isUp: at !== 0,
			};
		});
	});
}
