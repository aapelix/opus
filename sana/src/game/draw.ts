/** Draws things in an order that looks random but is the same each time. */

import { Digest } from "../files.ts";
import { order, runes, startsUpper, tokens, lowerAll } from "../text.ts";

/** CYCLES is how many times each mode comes before the days start over. */
export const CYCLES = 66;

const u64 = (n: bigint) => BigInt.asUintN(64, n);

/** mix is a step of splitmix64. */
export function mix(n: bigint | number): bigint {
	n = BigInt(n);
	n = u64((n ^ (n >> 30n)) * 0xbf58476d1ce4e5b9n);
	n = u64((n ^ (n >> 27n)) * 0x94d049bb133111ebn);
	return n ^ (n >> 31n);
}

/** Day is what a day's game is drawn by. */
export interface Day {
	seed: bigint;
	mode: number;
	/** cycle is how many times the mode has come before. */
	cycle: number;
}

const digests = new Map<string, bigint>();

/** digestOf remembers digests, as the same things are drawn from each day. */
function digestOf(key: string): bigint {
	let d = digests.get(key);
	if (d === undefined) digests.set(key, (d = new Digest().add(key).value));
	return d;
}

const compare = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

/** sortBy sorts by a number that it asks for once of each. */
export function sortBy<T>(items: Iterable<T>, by: (x: T) => bigint): T[] {
	return Array.from(items, (x): [T, bigint] => [x, by(x)])
		.sort((a, b) => compare(a[1], b[1]))
		.map((x) => x[0]);
}

const hash = (seed: bigint, key: string) => mix(seed ^ digestOf(key));

/** draw puts items in an order that comes from the seed and their keys. */
export function draw<T>(items: Iterable<T>, seed: bigint, key: (x: T) => string): T[] {
	return sortBy(items, (x) => hash(seed, key(x)));
}

/**
 * deal is draw, but each item has a cycle when it comes first, so that it does
 * not come again soon. When the data changes a little, most days keep their game.
 */
export function deal<T>(items: Iterable<T>, day: Day, key: (x: T) => string): T[] {
	const mode = mix(day.mode + 1);
	const [now, later]: [T[], T[]] = [[], []];
	for (const x of items) (Number(hash(mode, key(x)) % BigInt(CYCLES)) === day.cycle ? now : later).push(x);
	return [...draw(now, day.seed, key), ...draw(later, day.seed, key)];
}

export function shuffled(v: readonly string[], seed: bigint): string[] {
	let n = seed;
	return sortBy([...v].sort(order), () => (n = mix(u64(n + 1n))));
}

/** GRIM are the starts of words that don't suit a game, and FOUL parts that a word may not have even in the middle. */
const GRIM =
	"abort|ampu|helvet|hirte|hitler|holokaus|homo|insest|juutal|kidut|kulli|kuol|kusi|mulk|mustalai|natsi|neeker|orja|pedof|penis|" +
	"perkele|perse|pillu|piru|rotu|ruumi|ryss|saatan|seks|surma|syöpä|syövä|yhdyn|masturb|prostit|emätin|emätt|vagin|siitos|siitt|" +
	"sukupuol|sukuel|klitor|kiihot|käsiseks|kives|keskitysleir|tapet|tappa|tappo|teloit|terror";
const FOUL = "huora|huori|itsemur|itsetyyd|murha|pask|porno|raisk|vittu|väkival";
const UNFIT = new RegExp(`(?:${GRIM}|${FOUL})`);
const STARTS = new RegExp(`^(?:${GRIM})|${FOUL}`);

export function isGrim(text: string): boolean {
	return UNFIT.test(lowerAll(text)) && tokens(text).some((w) => STARTS.test(w));
}

/** isWhole is true of a sentence that makes sense alone. */
export function isWhole(text: string, least: number, most: number): boolean {
	const n = runes(text);
	// A formula or a table is lost from ", ja."
	const isOdd = /, ja\.|,\.| ,| \.|["”»([/…*‰]/;
	return n >= least && n <= most && !isOdd.test(text) && startsUpper(text) && /[.!?]$/.test(text) && !isGrim(text);
}
