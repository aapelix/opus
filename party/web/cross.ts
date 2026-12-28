/** Lets the bands of two styles play together, one of them a rock band. */

import { pick, shuffled, type Random } from "../src/ideas.ts";
import { STYLES, type Style } from "./styles.ts";

/** OFTEN is how many of the tunes have guests. */
const OFTEN = 0.4;

type Group = "bass" | "chords" | "lead";
/** SEATS are the places that a guest may take, and what belongs to each. */
const SEATS: [Group, (keyof Style)[]][] = [["bass", ["basses"]], ["chords", ["keys", "grip"]], ["lead", ["leads", "isRock"]]];

/** levelOf gives how loud a guest plays in a style, to be as loud as at home. */
const levelOf = (group: Group, { mix: own }: Style, { mix }: Style) => ((mix?.[group] ?? 1) * (mix?.all ?? 1)) / (own?.all ?? 1);

/** crossed gives a style with guests now and then, but not to an orchestra of a film. A rock band gets the rhythms of another, and the others get some players of a rock band. */
export function crossed(style: Style, random: Random): Style {
	if (style.isFilm || random() > OFTEN) return style;
	const others = STYLES.filter((other) => !other.isFilm && !other.isRock === !!style.isRock && !other.isQuiet === !style.isQuiet && (!style.isRock || (other.bar === style.bar && other.beat === style.beat)));
	if (!others.length) return style;
	const guest = pick(others, random);
	const name = `${style.name} + ${guest.name}`;
	if (style.isRock) return { ...style, name, grooves: guest.grooves, extras: guest.extras, swing: guest.swing };
	const mixed = { ...style, name, mix: { ...style.mix } };
	for (const [group, what] of shuffled(SEATS, random).slice(0, pick([1, 2, 2], random))) {
		Object.assign(mixed, Object.fromEntries(what.map((key) => [key, guest[key]])));
		mixed.mix[group] = levelOf(group, style, guest);
	}
	return mixed;
}
