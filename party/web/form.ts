/** Makes up in which order the parts of a tune come, and who plays in each. */

import { pick, shuffled, type Random } from "../src/ideas.ts";
import type { Style } from "./styles.ts";
import type { Part } from "./tune.ts";

export interface Section {
	bars: number;
	parts: Part[];
	/** song is which of the chords and melodies it has: 0 is the verse, 1 the chorus and 2 the bridge. */
	song: 0 | 1 | 2;
	groove: number;
	/** without is which of its drums the groove leaves out. */
	without?: number;
	/** isRising builds up to what comes, isHalf has the drums at half the speed, and isStopped has the band hit only the start of each bar. */
	isRising?: boolean;
	isHalf?: boolean;
	isStopped?: boolean;
	/** isOut lets the section end without a fill. */
	isOut?: boolean;
	/** isLifted is in another key. */
	isLifted?: boolean;
	/** isSwapped has the other instrument in the lead. */
	isSwapped?: boolean;
	/** swell is how loud it is at its start and at its end, compared with the usual. */
	swell?: [number, number];
}

/** NEXT tells what may come after each part. V is a verse, C a chorus, B a bridge, S a solo, D drums, H half speed, Q quiet, G bass, T stops, A melody alone, R a build-up. */
const NEXT: Record<string, string> = {
	V: "CCCSTRGV", C: "VVBBSSDQHGTA", B: "CRSVTD", S: "CCRVDHQ", D: "CSGV", H: "CRSV", Q: "RCVG", G: "CSVR", T: "CCVS", A: "CVR", R: "CCCS",
};
const QUIET: Record<string, string> = { V: "CCSQB", C: "VVBSQA", B: "CSVQ", S: "CVQ", Q: "CVB", A: "CV" };

const LAYERS: Part[] = ["stab", "arp", "pad", "extras"];

/** filmOf makes up an arc: it starts with next to nothing, grows to a height, falls nearly silent, and ends higher still. */
function filmOf(long: number, random: Random): Section[] {
	const one = <T>(from: readonly T[]) => pick(from, random);
	const some = (n: number, from: Part[]) => shuffled(from, random).slice(0, n);
	const top = (): Section => ({ bars: 8, song: 1, groove: 1, parts: ["drums", "bass", "drone", "stab", "lead", "pad", ...some(one([1, 2]), ["arp", "second", "extras"])] });
	const form: Section[] = [
		{ bars: one([2, 4]), song: 0, groove: 0, parts: ["drone", ...some(1, ["lead", "pad", "arp", "extras", "stab"])], swell: [0.65, 0.8], isOut: true },
		{ bars: one([4, 8]), song: 0, groove: 0, parts: ["drone", "lead", ...some(one([1, 2]), ["pad", "arp", "extras"])], swell: [0.75, 0.85], isOut: true },
	];
	const barsOf = () => form.reduce((sum, { bars }) => sum + bars, 0);
	// The height and the end take about 20 bars more.
	do form.push({ bars: 4, song: one([0, 2]), groove: one([0, 2]), parts: ["drone", "drums", "bass", ...some(2, ["stab", "arp", "extras", "lead"])], swell: [0.7, 0.95] });
	while (barsOf() < long - 20);
	form.push(
		{ ...top(), swell: [0.9, 1.05] },
		// Someone alone remembers the tune of the height.
		{ bars: one([2, 4]), song: 1, groove: 0, parts: ["lead", ...some(1, ["drone", "pad", "arp"])], swell: [0.7, 0.45], isSwapped: random() < 0.6, isOut: true },
		{ bars: 2, song: 0, groove: 0, parts: ["drone", "rise", ...some(1, ["arp", "pad"])], swell: [0.5, 0.95], isRising: true },
		{ ...top(), swell: [1.05, 1.2], isLifted: random() < 0.25 },
	);
	return form;
}

/** formOf makes up the order, for a tune that ends after about so many bars. */
export function formOf({ isQuiet, isClub, isFilm }: Pick<Style, "isQuiet" | "isClub" | "isFilm">, long: number, random: Random): Section[] {
	if (isFilm) return filmOf(long, random);
	const one = <T>(from: readonly T[]) => pick(from, random);
	const chance = (part: number) => random() < part;
	const some = (n: number, from: Part[]) => shuffled(from, random).slice(0, n);
	/** isThin is a tune with few players all the way. */
	const isThin = chance(0.35);
	const layers = (n: number) => (isThin ? Math.floor(n / 2) : n);
	const without = () => (chance(0.5) ? Math.floor(random() * 4) : undefined);
	const groove = () => Math.floor(random() * 3);

	const makers: Record<string, () => Section> = {
		V: () => ({ bars: 8, song: 0, groove: 0, without: without(), parts: ["drums", "bass", "lead", ...some(layers(one([1, 2, 3])), LAYERS)] }),
		C: () => ({ bars: 8, song: 1, groove: 1, parts: ["drums", "bass", "lead", "stab", ...some(layers(one([2, 3, 4])), ["second", "arp", "riff", "extras", "pad"])], isSwapped: chance(0.3) }),
		B: () => ({ bars: one([4, 8]), song: 2, groove: groove(), parts: ["drums", "bass", "lead", "pad", ...some(1, ["arp", "extras", "second"])], isSwapped: true }),
		S: () => ({ bars: 8, song: one([0, 1]), groove: groove(), without: without(), parts: ["drums", "bass", "solo", "stab", ...some(1, ["pad", "extras"])], isSwapped: chance(0.5) }),
		D: () => ({ bars: one([2, 4]), song: 0, groove: groove(), parts: ["drums", "extras"] }),
		H: () => ({ bars: one([4, 8]), song: one([1, 2]), groove: 0, parts: ["drums", "bass", "pad", "lead"], isHalf: true }),
		Q: () => ({ bars: one([4, 8]), song: one([0, 1, 2]), groove: 0, parts: ["pad", "lead", ...some(1, ["arp", "extras"])], isSwapped: chance(0.6), isOut: true }),
		G: () => ({ bars: 4, song: 0, groove: groove(), without: without(), parts: ["drums", "bass", ...some(1, ["riff", "extras", "arp"])] }),
		T: () => ({ bars: 4, song: one([0, 1]), groove: 0, parts: ["drums", "bass", "stab", "lead"], isStopped: true }),
		A: () => ({ bars: 4, song: one([0, 1]), groove: 0, parts: ["lead", "extras"], isOut: true }),
		R: () => ({ bars: one([2, 4]), song: one([0, 2]), groove: 0, parts: ["pad", "rise", ...some(2, ["arp", "extras", "lead"])], isRising: true }),
	};

	const intros: (() => Section[])[] = [
		() => [],
		() => [],
		() => [{ bars: 2, song: 0, groove: 0, parts: ["drums", "extras"] }],
		() => [{ bars: 2, song: 0, groove: 0, parts: ["bass"], isOut: true }, { bars: 2, song: 0, groove: 0, parts: ["bass", "drums"] }],
		() => [{ bars: 4, song: 0, groove: 0, parts: ["lead", "pad"], isOut: true }],
		() => [{ bars: 2, song: 1, groove: 0, parts: isClub ? ["arp", "pad", "rise"] : ["arp"], isRising: isClub, isOut: true }],
		() => [{ bars: 4, song: 0, groove: 1, parts: ["drums", "stab", "bass"] }],
		() => [{ bars: 2, song: 0, groove: 0, parts: ["stab"], isOut: true }, { bars: 2, song: 0, groove: 0, parts: ["stab", "drums"] }],
	];

	const form = one(intros)();
	const next = isQuiet ? QUIET : NEXT;
	let name = one(["V", "V", "C", "C", "S", "A", "B"]);
	let choruses = 0;
	for (let bars = 0; bars < long || choruses < 2; ) {
		const section = makers[name]();
		form.push(section);
		bars += section.bars;
		if (name === "C") choruses++;
		const isLate = bars >= long && choruses < 2;
		name = isLate && name !== "C" ? "C" : one([...next[name]].filter((other) => other !== "R" || isClub));
	}
	const last = form.at(-1)!;
	if (last.isRising) form.push(makers.C());
	else if (chance(isClub ? 0.4 : 0.12)) form.push({ ...makers.C(), isLifted: true });
	return form;
}
