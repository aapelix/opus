/** The styles of the tunes: the rhythms, scales and instruments that suit each, and how it is mixed. */

export type Mood = "lobby" | "draw" | "phone" | "fake" | "end";

/** Drum is a sound that has no key, or that is tuned to one. */
export type Drum =
	| "kick" | "boom" | "thud" | "punch" | "kick8" | "snare" | "crack" | "gate" | "march" | "brush" | "snare8" | "rim" | "clap" | "snap"
	| "hat" | "open" | "ride" | "hat8" | "crash" | "tom" | "conga" | "agogo" | "cowbell" | "clave" | "shaker" | "guiro" | "block"
	| "tambourine" | "triangle" | "impact" | "fat" | "bigtom" | "taiko" | "frame" | "doom";

export type Instrument =
	// for the bass
	| "saw" | "acid" | "sub" | "tuba" | "upright" | "slap" | "reese" | "rubber" | "pick"
	// for the chords
	| "stabs" | "epiano" | "organ" | "piano" | "accordion" | "brass" | "clav" | "nylon" | "strings" | "choir" | "pizz"
	| "crunch" | "acoustic" | "twelve" | "leslie" | "mellotron"
	// for the melody
	| "marimba" | "pulse" | "whistle" | "vibes" | "saws" | "steel" | "kantele" | "bell" | "clarinet" | "trumpet" | "chip" | "glass"
	| "guitar" | "flute" | "musicbox" | "melodica" | "strat" | "howl" | "moog"
	// for films
	| "braam" | "monks" | "celli" | "pipes" | "spiccato" | "singer" | "duduk" | "horns";

/** Kind is a way to make a melody, as in melody.ts. */
export type Kind = "hook" | "song" | "dance" | "riff" | "fanfare" | "talk" | "falling" | "morse" | "lick" | "wail" | "lament" | "theme";
export type Mode = "major" | "minor" | "dorian" | "mixolydian" | "phrygian" | "lydian" | "hijaz";

/**
 * MODES have the steps of a scale, the three keys it may be in, and chords. The
 * keys have one flat, none and one sharp, so that the sounds of the page, which
 * are in the scale of C D E G A, fit them all, but for one in hijaz. A chord is a step of the scale,
 * where 5! has its third made high, 4b its seventh low, and 1/5 share a bar.
 */
export const MODES: Record<Mode, { steps: number[]; roots: [number, number, number]; chords: string[] }> = {
	major: {
		steps: [0, 2, 4, 5, 7, 9, 11], roots: [5, 0, 7],
		chords: ["1 5 6 4", "4 5 3 6", "1 6 4 5", "4 1 5 6", "1 3 4 5", "6 4 1 5", "2 5 1 6", "1 4 1 5", "1/5 6/3 4/1 2/5", "4 3 2 1", "1 1 4 5", "1 4 2 5 3 6 2 5", "1/4 1/4 6/2 5"],
	},
	minor: {
		steps: [0, 2, 3, 5, 7, 8, 10], roots: [2, 9, 4],
		chords: ["1 6 3 7", "1 7 6 5!", "1 1 4 5!", "1 4 7 3", "6 7 1 1", "1 6 4 5!", "1 3 7 4", "4 1 5! 1", "1/7 6/7 1/7 6/5!", "1 1 6 7", "1 5 6 3 4 1 4 5!"],
	},
	dorian: { steps: [0, 2, 3, 5, 7, 9, 10], roots: [7, 2, 9], chords: ["1 4 1 4", "1 1 4 4", "1 2 1 4", "1 7 4 1", "1 3 4 1", "1/4 1/4 3/4 1", "1 1 1 1", "4 1 7 1"] },
	mixolydian: { steps: [0, 2, 4, 5, 7, 9, 10], roots: [0, 7, 2], chords: ["1 7 4 1", "1 1 7 4", "1 4 7 1", "1 5 7 4", "1/7 4/1 1/7 4", "4 1 7 1", "1 1 1 7"] },
	phrygian: { steps: [0, 1, 3, 5, 7, 8, 10], roots: [9, 4, 11], chords: ["1 2 1 2", "1 1 2 3", "1 2 3 2", "4 3 2 1", "1/2 1/2 3/2 1"] },
	lydian: { steps: [0, 2, 4, 6, 7, 9, 11], roots: [10, 5, 0], chords: ["1 2 1 2", "1 1 2 2", "1 2 7 3", "1 6 2 1", "1 3 2 2"] },
	hijaz: { steps: [0, 1, 4, 5, 7, 8, 10], roots: [2, 9, 4], chords: ["1 1 2 1", "1 2 1 7", "1 1 4 1", "4 1 2 1", "1 1 1 2"] },
};

/** Groove has the rows of the drums, of one bar or two: x is a hit, o a soft one, and h and l are high and low. */
export type Groove = Partial<Record<Drum, string>>;

export interface Style {
	name: string;
	moods: Mood[];
	/** bar is how many steps a bar has, and beat how many of them a beat has. */
	bar: number;
	beat: number;
	tempo: [number, number];
	/** swing is how much every other step is late. */
	swing: number;
	modes: Mode[];
	grooves: Groove[];
	/** extras are the percussion that comes and goes. */
	extras: [Drum, string][];
	/** bass has rows where a number is a step of the chord, 8 an octave up, and a leads to the next chord. */
	bass: string[];
	/** stab has rows where x is a chord, and o a short one that a guitar damps. */
	stab: string[];
	kinds: Kind[];
	/** chords are those that the style is known for, when they are not the usual ones of the mode. */
	chords?: Partial<Record<Mode, string[]>>;
	/** isPlain has chords of three notes, without the seventh. */
	isPlain?: boolean;
	/** isRock has guitar solos and fills of a rock band. grip is how its guitars hold the chords, and isPedal lets the bass stay on one key while they change. */
	isRock?: boolean;
	grip?: "power" | "open" | "boogie";
	isPedal?: boolean;
	/** isFilm grows from next to nothing to a height, over drones. hall is how many seconds its room echoes. */
	isFilm?: boolean;
	drones?: Instrument[];
	hall?: number;
	/** hand is how much the players stray from the beat: 1 is a band, and 0 a machine. */
	hand?: number;
	basses: Instrument[];
	keys: Instrument[];
	leads: Instrument[];
	arps: Instrument[];
	/** pads play the long chords. */
	pads: Instrument[];
	/** isQuiet leaves out what is loud: the crash and the fills. isClub has build-ups, and all gives way to the kick. */
	isQuiet?: boolean;
	isClub?: boolean;
	/** mix tells how much there is of each, compared with the usual. tone is where the high end is cut. */
	mix?: { all?: number; drums?: number; bass?: number; chords?: number; lead?: number; echo?: number; room?: number; tone?: number };
}

const SHAKE = "oooooooooooooooo";
const OFFBEAT = "..x...x...x...x.";
const BACKBEAT = "....x.......x...";
const FOUR = "x...x...x...x...";
const EIGHTHS = "x.o.x.o.x.o.x.o.";
const RUN = "x.oxx.oxx.oxx.ox";
const PARTY: Mood[] = ["lobby", "draw", "end"];

export const STYLES: Style[] = [
	{
		name: "funk", moods: ["lobby", "draw"], bar: 16, beat: 4, tempo: [100, 114], swing: 0.2, modes: ["dorian", "mixolydian"],
		grooves: [
			{ kick: "x..o..x.x.o...x.", snare: "....x..o.o..x..o", hat: "x.xxx.x.x.xxx.x." },
			{ kick: "x.x...x...x..x..", snare: "....x..o....x.oo", hat: "xooxxooxxooxxoox", clap: "............x..." },
			{ kick: "x.....x...x.....", snare: "....x.......x..o", ride: "x..xx..xx..xx..x", cowbell: "x...x...x...x..." },
		],
		extras: [["conga", "..h..h.l..h..hl."], ["shaker", SHAKE], ["cowbell", "x..x..x..x.x.x.."], ["tambourine", BACKBEAT]],
		bass: ["1..1..8.1..5..a.", "1.....8.1.5.7.a.", "1.8..15...7.8.a.", "11.8..7.5..1..a."], stab: ["..x...x...x...x.", "...x..x....x..x.", "xx.........x..x."],
		chords: { dorian: ["1 1 1 1", "1 4 1 4", "1 1 4 4", "1/4 1/4 1/4 1/4"], mixolydian: ["1 1 1 1", "1 1 4b 4b", "1 1 7 4b", "1 4b 1 5"] },
		kinds: ["hook", "riff", "morse"], basses: ["slap", "rubber"], keys: ["clav", "epiano", "guitar"], leads: ["clav", "trumpet", "guitar", "organ"], arps: ["guitar", "clav"], pads: ["organ", "strings"],
	},
	{
		name: "bossa", moods: ["lobby", "fake"], bar: 16, beat: 4, tempo: [118, 134], swing: 0, modes: ["major", "minor"], isQuiet: true,
		grooves: [
			{ thud: "x..xx..xx..xx..x", rim: "x..x..x...x..x..", brush: EIGHTHS },
			{ thud: "x.......x.......", rim: "..x..x..x..x..x.", shaker: "x.ox.ox.x.ox.ox." },
		],
		extras: [["triangle", "x.....o.x.....o."], ["conga", "......h...h...ll"], ["clave", "x..x..x...x.x..."]],
		bass: ["1..55...5..11...", "1.....5.5.....1."], stab: ["x..x..x..x..x...", "..x..x..x...x..x", "x.....x...x....."],
		chords: { major: ["2 5 1 6", "1 6 2 5", "1 1 2 5", "2 5 3 6 2 5 1 1", "1 4 3 6 2 5 1 1"], minor: ["1 4 7 3 6 2 5! 1", "1 1 2 5!", "4 7 3 6", "2 5! 1 1"] }, hand: 1.2,
		kinds: ["song", "talk"], basses: ["upright"], keys: ["nylon"], leads: ["flute", "vibes", "whistle", "nylon"], arps: ["nylon"], pads: ["strings", "flute"],
		mix: { all: 1.61, drums: 0.45, bass: 0.8, chords: 1.5, lead: 1.1, room: 1.6 },
	},
	{
		name: "dub", moods: ["lobby", "phone"], bar: 16, beat: 4, tempo: [70, 80], swing: 0.2, modes: ["minor", "dorian"],
		grooves: [
			{ boom: "........x.......", rim: "........x......o", hat: "..x.x.x...x.x.xx" },
			{ boom: "x.......x.......", rim: "........x.......", hat: "x.xxx.xxx.xxx.xx", conga: "...h..hl...h..hl" },
		],
		extras: [["shaker", EIGHTHS], ["guiro", "x.......x......."], ["block", "...........x..x."]],
		bass: ["1..1..5...7.8...", "1.....1.3.5.....", "..1.3.5...5.3.1."], stab: ["....x.......x...", "....x.x.....x.x."],
		chords: { minor: ["1 1 4 4", "1 7 1 7", "1 1 4 1", "1 4 1 5"], dorian: ["1 4 1 4", "1 1 7 7", "1 2 1 2"] }, isPlain: true, hand: 1.2,
		kinds: ["song", "riff"], basses: ["sub"], keys: ["organ", "guitar"], leads: ["melodica", "trumpet", "flute"], arps: ["guitar", "epiano"], pads: ["organ", "melodica"],
		mix: { all: 1.14, bass: 1.2, chords: 1.5, echo: 2.4, room: 1.6 },
	},
	{
		name: "lofi", moods: ["lobby", "phone"], bar: 16, beat: 4, tempo: [72, 86], swing: 0.34, modes: ["major", "dorian", "lydian"], isQuiet: true,
		grooves: [
			{ boom: "x..x......x.....", snap: BACKBEAT, hat: "x.o.x.oox.o.x.o." },
			{ boom: "x.....x...xx....", brush: BACKBEAT, hat: EIGHTHS, block: "...............x" },
		],
		extras: [["shaker", OFFBEAT], ["rim", "...x......x....."]],
		bass: ["1.....1...5.8...", "1..1......8.5...", "1.........1.3.5."], stab: ["x.....x.........", "x.............x.", "..x...x....x...."],
		chords: { major: ["2 5 1 6", "4 3 2 1", "4 3 6 2", "1 6 2 5"], dorian: ["1 4 1 4", "2 1 2 1", "1 1 4 4"] }, hand: 1.4,
		kinds: ["song", "hook"], basses: ["sub", "upright"], keys: ["epiano"], leads: ["musicbox", "vibes", "nylon", "epiano"], arps: ["epiano", "kantele"], pads: ["epiano", "choir"],
		mix: { all: 1.35, drums: 0.7, chords: 1.9, lead: 0.9, room: 1.3, tone: 3200 },
	},
	{
		name: "surf", moods: ["draw", "fake"], bar: 16, beat: 4, tempo: [148, 168], swing: 0, modes: ["phrygian", "minor", "mixolydian"],
		grooves: [
			{ punch: "x.....x.x.......", crack: "....x.x.....x...", ride: "x.x.x.x.x.x.x.x." },
			{ punch: "x...x...x...x...", crack: "....x.......x.x.", tom: "h.h.l.h.h.h.l.l." },
		],
		extras: [["tambourine", BACKBEAT], ["cowbell", FOUR]],
		bass: ["1.1.1.1.5.5.8.a.", "1.1.3.3.5.5.3.3.", "1.1.8.8.1.1.7.7."], stab: ["x...............", "x.....x.....x..."],
		chords: { phrygian: ["4 3 2 1!", "1! 2 1! 2", "1! 1! 2 3 4 3 2 1!"], minor: ["1 7 6 5!", "1 1 4 1 5! 4 1 1", "1 4 1 5!"], mixolydian: ["1 1 4 1 5! 4 1 5!", "1 7 4 1", "1 7 1 7"] }, isPlain: true,
		kinds: ["morse", "riff", "dance"], basses: ["rubber", "upright"], keys: ["guitar", "organ"], leads: ["guitar", "trumpet", "organ"], arps: ["guitar"], pads: ["organ"],
		mix: { all: 0.78, drums: 0.75, lead: 1.5, room: 2.6, echo: 1.3 },
	},
	{
		name: "disco", moods: ["draw", "end"], bar: 16, beat: 4, tempo: [116, 126], swing: 0, modes: ["major", "minor", "dorian"],
		grooves: [
			{ kick: FOUR, snare: BACKBEAT, hat: "x.xxx.xxx.xxx.xx", open: OFFBEAT },
			{ kick: "x...x...x...x.x.", clap: BACKBEAT, hat: OFFBEAT, tambourine: "o.oxo.oxo.oxo.ox" },
		],
		extras: [["conga", "..h.hl..h.h.hl.."], ["cowbell", "x.x.x..x.x.x.x.."], ["shaker", SHAKE]],
		bass: ["1.8.1.8.1.8.1.8.", "1..11.8.1..15.8.", "..1.8.1...1.8.a."], stab: ["x..x..x...x..x..", "..x..x..x..x..x.", "..x...x...x...x."],
		hand: 0.7,
		kinds: ["hook", "falling", "song"], basses: ["slap", "rubber"], keys: ["strings", "guitar", "brass"], leads: ["strings", "trumpet", "epiano", "flute"], arps: ["guitar", "clav"], pads: ["strings"], isClub: true,
	},
	{
		name: "house", moods: ["draw", "end"], bar: 16, beat: 4, tempo: [120, 128], swing: 0.12, modes: ["minor", "dorian"],
		grooves: [
			{ punch: FOUR, clap: BACKBEAT, open: OFFBEAT },
			{ punch: "x...x...x...x..x", clap: BACKBEAT, hat: "..xo..x...xo..x.", rim: "...x..x....x..x." },
		],
		extras: [["shaker", RUN], ["conga", "h..l..h.h..l..hh"], ["tambourine", OFFBEAT]],
		bass: ["..1...1...1...1.", "1..1..1...1..8..", "..1..1.8..1..1.a"], stab: ["x..x..x..x..x...", "x..x...x..x..x..", "x.x..x..x..x..x."],
		hand: 0.3,
		kinds: ["morse", "hook"], basses: ["rubber", "acid"], keys: ["piano", "organ"], leads: ["bell", "piano", "flute", "organ"], arps: ["epiano", "glass"], pads: ["organ", "strings"], isClub: true,
		mix: { all: 0.87, chords: 2, lead: 0.8 },
	},
	{
		name: "chip", moods: ["lobby", "draw", "phone"], bar: 16, beat: 4, tempo: [138, 160], swing: 0, modes: ["major", "minor", "mixolydian"],
		grooves: [
			{ kick8: "x.....x.x.......", snare8: BACKBEAT, hat8: "x.x.x.x.x.x.x.x." },
			{ kick8: "x...x...x...x...", snare8: "....x.......x.xx", hat8: "..x...x...x...x." },
			{ kick8: "x..x..x...x.....", snare8: "....x..x....x...", hat8: "xoxoxoxoxoxoxoxo" },
		],
		extras: [["hat8", "..............xx"], ["block", "..x.....x.....x."]],
		bass: ["1.1.8.1.1.1.8.1.", "1.8.1.8.1.8.1.8.", "1..1..1.5..5..5."], stab: ["x...x...x...x...", "..x...x...x...x."],
		isPlain: true, hand: 0,
		kinds: ["dance", "falling", "fanfare"], basses: ["chip"], keys: ["chip"], leads: ["chip", "pulse"], arps: ["chip"], pads: ["chip"],
		mix: { all: 1.39, drums: 0.8, chords: 0.8, lead: 1.1, echo: 0.6, room: 0 },
	},
	{
		name: "jungle", moods: ["draw", "fake"], bar: 16, beat: 4, tempo: [164, 176], swing: 0.05, modes: ["minor", "dorian", "lydian"],
		grooves: [
			{ punch: "x.x.......xx....", crack: "....x..o.o..x..o", ride: "x.x.x.x.x.x.x.x." },
			{ punch: "x.........x.....x.x.......x.....", crack: "....x..o.o..x.......x..x.o....x.", hat: "x.x.x.x.x.x.x.x." },
		],
		extras: [["conga", "...h..l...h.h..."], ["shaker", SHAKE], ["block", "..x..x....x....."]],
		bass: ["1...............", "1.......7.......", "1.....1...5....."], stab: ["x...............", "...x......x....."],
		hand: 0.4,
		kinds: ["song"], basses: ["reese", "sub"], keys: ["epiano", "choir"], leads: ["flute", "bell", "vibes"], arps: ["epiano", "glass"], pads: ["choir", "strings"], isClub: true,
		mix: { drums: 0.85, chords: 1.7, room: 2, echo: 1.5 },
	},
	{
		name: "humppa", moods: ["phone", "end", "lobby"], bar: 16, beat: 4, tempo: [118, 134], swing: 0, modes: ["minor", "major"],
		grooves: [
			{ thud: "x.......x.......", march: "....x.......x...", hat: "....x.......x..." },
			{ thud: "x.......x.......", march: "....x..oo.o.x.oo", block: "x.x.x.x.x.x.x.xx" },
		],
		extras: [["tambourine", BACKBEAT], ["cowbell", FOUR], ["triangle", OFFBEAT], ["agogo", "h...l...h.h.l..."]],
		bass: ["1.......5.......", "1.......5...5.a.", "1.......5...a..."], stab: ["....x.......x...", "....x.x.....x..."],
		chords: { minor: ["1 1 5! 5! 5! 5! 1 1", "1 1 4 1 5! 5! 1 1", "4 1 5! 1", "1 5! 5! 1"], major: ["1 1 5 5 5 5 1 1", "1 4 5 1", "4 1 5 1", "1 5 5 1"] }, isPlain: true,
		kinds: ["dance", "falling"], basses: ["tuba"], keys: ["accordion", "piano"], leads: ["accordion", "clarinet", "trumpet"], arps: ["kantele"], pads: ["accordion"],
		mix: { all: 1.47, drums: 0.7, chords: 1.4, lead: 1.2 },
	},
	{
		name: "waltz", moods: ["phone", "lobby", "fake"], bar: 12, beat: 4, tempo: [136, 164], swing: 0, modes: ["minor", "major"], isQuiet: true,
		grooves: [{ thud: "x...........", brush: "....x...x...", hat: "....o...o..." }, { thud: "x...........", brush: "....x...x.oo", tambourine: "....o...o..." }],
		extras: [["triangle", "x..........."], ["block", "x...x...x..."]],
		bass: ["1...........", "1.......a..."], stab: ["....x...x...", "....x...x.x."],
		chords: { minor: ["1 1 4 4 5! 5! 1 1", "1 1 5! 5! 5! 5! 1 1", "4 1 5! 1", "1 4 7 3 6 4 5! 1"], major: ["1 1 5 5 5 5 1 1", "1 4 5 1", "1 6 2 5", "1 1 4 4 1 5 1 1"] }, isPlain: true,
		kinds: ["song", "dance", "falling"], basses: ["tuba", "upright"], keys: ["accordion", "nylon", "pizz"], leads: ["accordion", "strings", "kantele", "clarinet"], arps: ["kantele"], pads: ["accordion", "strings"],
		mix: { all: 1.67, drums: 0.5, bass: 0.85, chords: 1.6, lead: 1.2, room: 1.8 },
	},
	{
		name: "jig", moods: ["draw", "phone", "end"], bar: 12, beat: 3, tempo: [112, 128], swing: 0, modes: ["dorian", "mixolydian", "major"],
		grooves: [{ thud: "x..x..x..x..", conga: "h.ll.hh.ll.h", tambourine: "..x..x..x..x" }, { thud: "x.....x.....", clap: "...x.....x..", shaker: "xooxooxooxoo" }],
		extras: [["block", "x.xx.xx.xx.x"], ["agogo", "h..l..h..h.l"]],
		bass: ["1.....5.....", "1..5..8..5..", "1..1..5..a.."], stab: ["x..x..x..x..", "..x..x..x..x", "x.xx.xx.xx.x"],
		chords: { dorian: ["1 1 7 7", "1 7 1 7", "1 1 7 1", "1 4 7 1"], mixolydian: ["1 1 7 7", "1 4 7 1", "1 7 4 1"], major: ["1 1 4 5", "1 4 1 5", "1 5 4 5", "1 4 5 1"] }, isPlain: true,
		kinds: ["dance"], basses: ["upright", "tuba"], keys: ["guitar", "nylon", "accordion"], leads: ["whistle", "kantele", "flute", "accordion"], arps: ["kantele"], pads: ["accordion", "strings"],
		mix: { all: 1.2, drums: 0.75, chords: 1.3, lead: 1, room: 1.3 },
	},
	{
		name: "ska", moods: ["phone", "draw"], bar: 16, beat: 4, tempo: [134, 152], swing: 0.08, modes: ["major", "mixolydian", "minor"],
		grooves: [{ punch: "........x.......", crack: "........x.......", hat: EIGHTHS }, { punch: "x.......x.......", crack: BACKBEAT, open: OFFBEAT }],
		extras: [["tambourine", OFFBEAT], ["conga", "..h...hl..h...hl"], ["cowbell", FOUR]],
		bass: ["1...3...5...3...", "1...5...8...5.a.", "1.1.3.3.5.5.a.a."], stab: [OFFBEAT, "..x...x...xx..x."],
		chords: { major: ["1 4 5 4", "1 6 4 5", "1 5 4 5", "1 1 4 5"] }, isPlain: true,
		kinds: ["fanfare", "talk", "hook"], basses: ["upright", "rubber"], keys: ["organ", "guitar"], leads: ["trumpet", "melodica", "clarinet"], arps: ["guitar"], pads: ["organ"],
		mix: { chords: 1.6 },
	},
	{
		name: "spy", moods: ["fake"], bar: 16, beat: 4, tempo: [100, 112], swing: 0.16, modes: ["minor", "phrygian"],
		grooves: [{ kick: "x.........x.....", snare: "............x..o", ride: "x..xx..xx..xx..x" }, { kick: "x..x......x.....", rim: BACKBEAT, hat: "x.xxx.xxx.xxx.xx" }],
		extras: [["snap", BACKBEAT], ["conga", "..h....l..h..l.."], ["block", "...x..x........."]],
		bass: ["1..1..5.8..5..a.", "1.1...8.5.1...a.", "1...3...5...7..."], stab: ["......x.........", "...x......x.....", "x.............x."],
		kinds: ["riff", "hook", "talk"], basses: ["upright", "rubber"], keys: ["brass", "vibes"], leads: ["guitar", "flute", "vibes", "trumpet"], arps: ["vibes"], pads: ["strings", "vibes"],
		mix: { all: 1.18, chords: 1.6, room: 1.6 },
	},
	{
		name: "tango", moods: ["fake", "phone"], bar: 16, beat: 4, tempo: [112, 126], swing: 0, modes: ["minor"],
		grooves: [{ thud: "x...x...x...x.x.", march: "..............oo" }, { thud: "x.....x.x...x...", rim: "......x.....x...", clave: "x..x..x........." }],
		extras: [["snap", "............x..."], ["guiro", "x.......x......."]],
		bass: ["1...5...8...5.a.", "1.....5.8...5...", "1..1..5...5...a."], stab: ["x...x...x...x.x.", "x..x..x.....x...", "x.....x.x...x..."],
		chords: { minor: ["1 1 5! 5! 5! 5! 1 1", "1 5! 5! 1", "4 1 5! 1", "1 7 6 5!", "1 1 4 4 1 5! 1 1"] }, isPlain: true,
		kinds: ["falling", "song", "talk"], basses: ["upright"], keys: ["pizz", "accordion", "strings"], leads: ["accordion", "strings", "clarinet"], arps: ["pizz"], pads: ["strings", "accordion"],
		mix: { all: 1.26, drums: 0.65, chords: 1.9, lead: 1.3, room: 1.5 },
	},
	{
		name: "trap", moods: ["fake", "draw"], bar: 16, beat: 4, tempo: [66, 76], swing: 0, modes: ["phrygian", "minor"],
		grooves: [
			{ boom: "x......x..x.....", clap: "........x.......", hat: "x.x.x.xxx.x.xxxx" },
			{ boom: "x..x......x..x..", snap: "........x.....x.", hat: "xxx.xxx.xxoxoxxx" },
		],
		extras: [["rim", "...x..x......x.."], ["triangle", "x..............."]],
		bass: ["1......1..5.....", "1..1......8..a..", "1.....1...1...a."], stab: ["x...............", "x.......x......."],
		isPlain: true, hand: 0.3,
		kinds: ["hook", "morse"], basses: ["sub"], keys: ["choir", "bell"], leads: ["bell", "musicbox", "nylon", "flute"], arps: ["musicbox", "kantele"], pads: ["choir"], isClub: true,
		mix: { all: 1.13, bass: 1.3, chords: 1.5, room: 1.8 },
	},
	{
		name: "sneak", moods: ["fake", "phone"], bar: 16, beat: 4, tempo: [94, 112], swing: 0.12, modes: ["minor", "phrygian", "lydian"], isQuiet: true,
		grooves: [{ snap: BACKBEAT }, { block: "x.....x.....x...", snap: BACKBEAT, brush: "..x...x...x...x." }, { thud: "x.......x.......", clave: "......x.......x." }],
		extras: [["rim", ".......x.......x"], ["triangle", "x..............................."], ["tom", "............l.l."]],
		bass: ["1...5...1...5...", "1...3...5...a...", "1.......5.a....."], stab: ["....x.......x...", "..x.......x....."],
		kinds: ["talk", "falling", "riff"], basses: ["pizz", "upright"], keys: ["pizz"], leads: ["clarinet", "pizz", "marimba"], arps: ["pizz"], pads: ["clarinet", "strings"],
		mix: { all: 1.52, chords: 1.6, lead: 1.2, room: 2 },
	},
	{
		name: "musicbox", moods: ["phone", "fake"], bar: 12, beat: 4, tempo: [92, 116], swing: 0, modes: ["major", "lydian", "minor"], isQuiet: true,
		grooves: [{ triangle: "o..........." }, { shaker: "o...o...o..." }],
		extras: [["block", "o.....o....."], ["agogo", "h..........."]],
		bass: ["1...........", "1.....5....."], stab: ["....x...x...", "x..........."],
		isPlain: true,
		kinds: ["song", "falling"], basses: ["upright"], keys: ["kantele", "choir"], leads: ["musicbox", "kantele", "bell"], arps: ["musicbox", "kantele"], pads: ["choir", "flute"],
		mix: { all: 2.17, bass: 0.6, chords: 1.4, lead: 1.1, echo: 1.6, room: 2.6 },
	},
	{
		name: "samba", moods: PARTY, bar: 16, beat: 4, tempo: [116, 128], swing: 0.08, modes: ["major", "mixolydian"],
		grooves: [
			{ tom: "l.......h.......", shaker: "xooxxooxxooxxoox", agogo: "h.h.ll.h.h.l.ll.", snare: "xoxxoxoxxoxxoxox" },
			{ tom: "l...l...h..hh...", conga: "h.hl..hhl.h.l.hl", tambourine: RUN, rim: "x..x..x...x.x..." },
		],
		extras: [["clave", "x..x..x...x.x..."], ["guiro", "x..xx..xx..xx..x"], ["cowbell", "x.x.xx.x.x.xx.x."]],
		bass: ["1..15..58..85..a", "1..5..1.5..8..a.", "1...5..58...5..a"], stab: ["x..x..x...x.x...", "..x.x..x.x..x..x"],
		chords: { major: ["2 5 1 6", "1 6 2 5", "1 1 2 5", "4 5 3 6 2 5 1 1"] },
		kinds: ["talk", "hook", "dance"], basses: ["slap", "upright"], keys: ["nylon", "brass"], leads: ["flute", "trumpet", "nylon", "accordion"], arps: ["nylon"], pads: ["strings", "organ"],
		mix: { all: 1.07, drums: 0.9, chords: 1.6 },
	},
	{
		name: "march", moods: ["end", "phone"], bar: 16, beat: 4, tempo: [108, 122], swing: 0, modes: ["major", "mixolydian"],
		grooves: [
			{ thud: "x.......x.......", march: "..x.xxx...x.xxxx", open: "....o.......o..." },
			{ thud: "x...x...x...x...", march: "x.xxx.xxx.xxxxxx", crash: "x..............." },
		],
		extras: [["agogo", "h...h...h.hhh..."], ["block", EIGHTHS]],
		bass: ["1.......5.......", "1...5...1...5.a.", "1...3...5...8..."], stab: ["....x.......x...", "x.....x.x......."],
		chords: { major: ["1 1 5 1", "1 4 1 5", "4 1 5 1", "1 5 1 4 1 4 5 1"] }, isPlain: true,
		kinds: ["fanfare"], basses: ["tuba"], keys: ["brass"], leads: ["trumpet", "flute", "clarinet"], arps: ["bell"], pads: ["brass", "flute"],
		mix: { all: 1.21, drums: 0.75, chords: 1.5, lead: 1.2, room: 1.6 },
	},
	{
		name: "rave", moods: ["end", "draw"], bar: 16, beat: 4, tempo: [134, 146], swing: 0, modes: ["minor", "major"],
		grooves: [
			{ punch: FOUR, clap: BACKBEAT, open: OFFBEAT, hat: SHAKE },
			{ punch: "x...x...x...x.xx", gate: BACKBEAT, open: OFFBEAT },
		],
		extras: [["shaker", RUN], ["cowbell", "x..x..x..x..x..."]],
		bass: ["..1...1...1...1.", "..11..11..11..11", "1.118.111.118.11"], stab: ["x..x..x..x..x.x.", "x..x..x...x..x.."],
		isPlain: true, hand: 0,
		kinds: ["hook", "morse", "falling"], basses: ["acid", "saw"], keys: ["saws", "piano"], leads: ["saws", "chip", "bell"], arps: ["saws", "chip"], pads: ["saws", "choir"], isClub: true,
		mix: { all: 0.76 },
	},
	{
		name: "swing", moods: ["end", "lobby", "fake"], bar: 12, beat: 3, tempo: [142, 172], swing: 0, modes: ["mixolydian", "minor", "dorian"],
		grooves: [
			{ thud: "x..x..x..x..", ride: "x..x.xx..x.x", brush: "...x.....x.." },
			{ thud: "x.....x..o..", ride: "x..x.xx..x.x", crack: "...x....ox..", hat: "...x.....x.." },
		],
		extras: [["snap", "...x.....x.."], ["tom", "l..l..l..l.h"], ["cowbell", "x..x..x..x.."]],
		bass: ["1..3..5..a..", "1..5..7..5..", "1..3..5..7..", "1..1..5..a.."], stab: ["..x.........", "..x..x......", "x.......x..."],
		chords: { mixolydian: ["1 4b 1 1 5! 4b 1 5!", "1 1 4b 4b 1 1 5! 1", "1 6 2 5!"], minor: ["1 1 4 1", "2 5! 1 1", "1 4 7 3 6 2 5! 1"] },
		kinds: ["talk", "hook", "riff"], basses: ["upright"], keys: ["brass", "piano"], leads: ["clarinet", "trumpet", "vibes", "piano"], arps: ["piano"], pads: ["clarinet", "brass"],
		mix: { all: 1.13, drums: 0.75, chords: 2, lead: 1.2, room: 1.4 },
	},
	{
		name: "boogie", moods: ["lobby", "end"], bar: 12, beat: 3, tempo: [124, 146], swing: 0, modes: ["mixolydian"],
		grooves: [{ punch: "x.....x.x...", crack: "...x.....x..", ride: "x.xx.xx.xx.x" }, { punch: "x..x..x..x..", crack: "...x.....x.x", hat: "x.xx.xx.xx.x", clap: "...x.....x.." }],
		extras: [["tambourine", "...x.....x.."], ["cowbell", "x..x..x..x.."]],
		bass: ["1.13.35.57.5", "1.15.57.75.5", "1.18.85.53.3"], stab: ["..x..x..x..x", "x..........."],
		chords: { mixolydian: ["1 4b 1 1 5! 4b 1 5!", "1 5! 4b 4b 1 5! 1 5!", "1 1 4b 1 5! 4b 1 1", "1 1 4b 4b 1 5! 1 1"] },
		kinds: ["riff", "hook", "dance"], basses: ["rubber", "upright"], keys: ["piano", "organ"], leads: ["guitar", "piano", "organ", "trumpet"], arps: ["piano"], pads: ["organ"],
		mix: { all: 0.92, chords: 1.6, lead: 1.2 },
	},
	{
		name: "neon", moods: ["draw", "end", "lobby"], bar: 16, beat: 4, tempo: [84, 104], swing: 0, modes: ["minor", "lydian"],
		grooves: [{ punch: "x.......x.x.....", gate: BACKBEAT, hat: EIGHTHS }, { punch: "x...x...x...x...", gate: BACKBEAT, tom: "..............hl" }],
		extras: [["clap", "............x..."], ["tambourine", OFFBEAT]],
		bass: ["1.1.1.1.1.1.1.1.", "1.118.111.118.11", "1..1..1.1..1..8."], stab: ["x...............", "x.....x........."],
		isPlain: true, hand: 0.2,
		kinds: ["song", "falling"], basses: ["saw", "reese"], keys: ["strings", "choir"], leads: ["saws", "pulse", "bell"], arps: ["saws", "pulse", "glass"], pads: ["strings", "choir"], isClub: true,
		mix: { all: 1.16, chords: 1.6, echo: 1.7, room: 2.2 },
	},
	{
		name: "calypso", moods: ["lobby", "phone"], bar: 16, beat: 4, tempo: [98, 114], swing: 0.06, modes: ["major", "mixolydian"],
		grooves: [{ thud: "x...x...x...x...", rim: "...x..x....x..x.", shaker: "xooxxooxxooxxoox" }, { thud: "x..x..x.x..x..x.", conga: "h..h.l..h..h.ll.", hat: OFFBEAT }],
		extras: [["clave", "x..x..x...x.x..."], ["agogo", "h..h..l.h.h.l..."], ["guiro", "x...x.x.x...x.x."]],
		bass: ["1..1..5.8..8..5.", "1.....5...8.5.a.", "1..5..8...5.8.a."], stab: ["..x..x..x...x...", OFFBEAT],
		chords: { major: ["1 4 5 1", "1 1 5 1", "1 4 1 5", "1 6 2 5"] }, isPlain: true,
		kinds: ["hook", "talk", "fanfare"], basses: ["upright", "tuba"], keys: ["nylon", "marimba"], leads: ["steel", "marimba"], arps: ["steel", "kantele"], pads: ["organ", "steel"],
		mix: { all: 1.1, drums: 0.7, chords: 1.5, lead: 1.1 },
	},
	{
		name: "cumbia", moods: ["lobby", "draw", "end"], bar: 16, beat: 4, tempo: [88, 104], swing: 0, modes: ["minor", "dorian"],
		grooves: [{ kick: "x.......x.......", guiro: "x.oox.oox.oox.oo", conga: "..h...h...h.l.l.", rim: "x..x..x...x.x..." }, { kick: FOUR, guiro: "x.oox.oox.oox.oo", cowbell: "x...x...x...x...", tom: "..........h.l.l." }],
		extras: [["agogo", "..h...h...h.l..."], ["shaker", SHAKE], ["block", "x..x..x...x.x..."]],
		bass: ["1.......3...5...", "1.....1.3...5...", "1...5...8...5..."], stab: ["....x.......x...", "....x.x.....x.x."],
		chords: { minor: ["1 1 5! 5!", "1 7 6 5!", "1 4 5! 1", "1 7 1 7"] }, isPlain: true,
		kinds: ["dance", "riff", "hook"], basses: ["rubber", "upright"], keys: ["accordion", "organ"], leads: ["accordion", "flute", "guitar", "clarinet"], arps: ["guitar"], pads: ["organ", "accordion"],
		mix: { all: 1.26, chords: 1.4, lead: 1.2 },
	},
	{
		name: "balkan", moods: ["fake", "end", "phone"], bar: 14, beat: 4, tempo: [132, 154], swing: 0, modes: ["phrygian", "minor", "dorian"],
		grooves: [{ thud: "x.....x...x...", conga: "h.hll.h.l.h.ll", tambourine: "..x.x...x...x." }, { punch: "x.....x...x...", crack: "....x...x...x.", hat: "x.x.x.x.x.x.x." }],
		extras: [["clap", "....x...x...x."], ["block", "x.xx..x.x.x.xx"]],
		bass: ["1.....5...8...", "1...1.5...5.a.", "1.....1...5..."], stab: ["..x.x...x...x.", "x.....x...x..."],
		chords: { phrygian: ["1! 1! 2 1!", "1! 2 7 1!", "1! 4 2 1!"], minor: ["1 1 4 5!", "1 4 1 5!", "4 1 5! 1"] }, isPlain: true,
		kinds: ["dance", "falling"], basses: ["tuba", "rubber"], keys: ["accordion", "guitar"], leads: ["clarinet", "trumpet", "accordion"], arps: ["guitar"], pads: ["accordion", "clarinet"],
		mix: { drums: 0.85, chords: 1.4, lead: 1.2 },
	},
	{
		name: "britpop", moods: ["lobby", "draw", "end"], bar: 16, beat: 4, tempo: [80, 104], swing: 0.06, modes: ["major", "mixolydian"], isRock: true, grip: "open",
		grooves: [
			{ punch: "x.....x.x.x.....", fat: BACKBEAT, hat: EIGHTHS },
			{ punch: "x..x....x.x...x.", fat: "....x..o....x..o", open: "x...x...x...x..." },
			{ punch: "x.x...x...x.x...", fat: BACKBEAT, ride: "x.x.x.x.x.x.x.x.", tambourine: EIGHTHS },
		],
		extras: [["tambourine", EIGHTHS], ["shaker", RUN], ["tambourine", BACKBEAT]],
		bass: ["1.1.1.1.1.1.1.1.", "1.....1.1.1...a.", "1.1.1.5.8.5.1.a."], stab: ["x...x.xx..x.x.x.", "x...x...x.xxx.xx", "x.......x.x.x...", "x..x..x...x.x.xx"],
		chords: { major: ["1 5 6 4", "1 5 2 4", "6 1 5 2", "1 3 4 5", "1 1 5 5 2 2 4 4", "4 5 1 6", "1/5 6/3 4/1 5"], mixolydian: ["1 7 4 1", "1 1 7 4", "1 5 7 4"] }, isPlain: true,
		kinds: ["song", "hook", "falling"], basses: ["pick"], keys: ["crunch", "crunch", "acoustic"], leads: ["howl", "strat", "leslie"], arps: ["strat", "acoustic", "piano"], pads: ["mellotron", "leslie", "strings"],
		mix: { drums: 0.8, bass: 1.1, chords: 2, lead: 1.2 },
	},
	{
		name: "chug", moods: ["lobby", "draw", "end"], bar: 12, beat: 3, tempo: [126, 164], swing: 0, modes: ["mixolydian"], isRock: true, grip: "boogie",
		grooves: [
			{ punch: "x.....x.....", fat: "...x.....x..", hat: "x.xx.xx.xx.x" },
			{ punch: "x..x..x..x..", fat: "...x.....x..", ride: "x.xx.xx.xx.x" },
			{ punch: "x.x...x.x...", fat: "...x.....x.o", open: "x..x..x..x.." },
		],
		extras: [["tambourine", "...x.....x.."], ["clap", "...x.....x.."], ["cowbell", "x..x..x..x.."]],
		bass: ["1.11.11.11.1", "1..1..5..5..", "1..3..5..3.."], stab: ["x.xx.xx.xx.x", "x.ox.ox.ox.o", "x.xx.ox.xx.o"],
		chords: { mixolydian: ["1 1 1 1 4b 4b 1 1", "1 4b 1 1 5! 4b 1 5!", "1 1 4b 1", "1 1 5! 4b", "1 1 7 4b"] },
		kinds: ["lick", "riff", "hook"], basses: ["pick"], keys: ["crunch"], leads: ["howl", "strat", "piano"], arps: ["piano"], pads: ["leslie"],
		mix: { drums: 0.7, bass: 1.1, chords: 1.9, lead: 1.1 },
	},
	{
		name: "barracks", moods: ["fake", "phone", "end"], bar: 16, beat: 4, tempo: [94, 110], swing: 0, modes: ["minor"], isRock: true, grip: "power",
		grooves: [
			{ punch: "x.......x.x.....", fat: BACKBEAT, hat: EIGHTHS },
			{ punch: "x.......x.......", gate: BACKBEAT, bigtom: "..........h.h.ll", march: "..o.oo..o.o.oooo" },
			{ punch: "x...x...x...x...", gate: BACKBEAT, bigtom: "x.....h.....l.l." },
		],
		extras: [["march", "x.oox.oox.ooxxoo"], ["tambourine", BACKBEAT], ["shaker", EIGHTHS]],
		bass: ["1.1.1.1.1.1.1.1.", "1...1.1.1...1.a.", "1.....1.5.....a."], stab: ["x...............", "x.......x.......", "x.oox.oox.oox.oo"],
		chords: { minor: ["1 1 6 7", "1 6 7 1", "1 7 6 7", "4 1 7 1", "6 7 1 1", "1 1 4 4 6 7 1 1"] }, isPlain: true,
		kinds: ["song", "fanfare", "falling"], basses: ["pick", "saw"], keys: ["crunch"], leads: ["howl", "choir", "strat"], arps: ["pulse", "strat"], pads: ["choir", "strings", "mellotron"],
		mix: { drums: 0.8, bass: 1.2, chords: 2.1, lead: 1.2, room: 1.8 },
	},
	{
		name: "twang", moods: ["draw", "phone", "fake"], bar: 16, beat: 4, tempo: [132, 152], swing: 0.05, modes: ["minor", "dorian"], isRock: true, grip: "open",
		grooves: [
			{ thud: "x.......x.x.....", crack: BACKBEAT, hat: "x.x.x.x.x.x.x.xo" },
			{ thud: "x.....x.x.......", crack: "....x..o....x...", ride: "x.x.x.x.x.x.x.x." },
			{ thud: "x...x...x...x...", rim: BACKBEAT, hat: "x.oox.oox.oox.oo" },
		],
		extras: [["shaker", EIGHTHS], ["conga", "..h...hl..h...hl"], ["tambourine", OFFBEAT]],
		bass: ["1...5...1...5.a.", "1..11...5..5..a.", "1.....1.5...8..."], stab: ["....x.......x...", "..x...x...x...x.", "x.....x.....x..."],
		chords: { minor: ["1 7 6 5!", "1 1 6 7", "1 1 7 7 6 6 5! 5!", "6 7 1 1", "1 4 6 5!"], dorian: ["1 7 4 1", "1 1 4 4", "1 3 7 4"] }, isPlain: true,
		kinds: ["lick", "talk", "lick"], basses: ["pick", "rubber"], keys: ["strat", "acoustic"], leads: ["strat"], arps: ["strat"], pads: ["leslie"],
		mix: { all: 1.1, drums: 0.9, chords: 1.6, lead: 1.2, room: 1.3 },
	},
	{
		name: "ballad", moods: ["lobby", "phone", "fake"], bar: 12, beat: 3, tempo: [66, 82], swing: 0, modes: ["minor", "major"], isQuiet: true, isRock: true, grip: "open",
		grooves: [
			{ thud: "x.....x....x", rim: "...x.....x..", hat: "x.xx.xx.xx.x" },
			{ thud: "x.....x.....", brush: "...x.....x..", ride: "x..x..x..x.." },
		],
		extras: [["shaker", "xooxooxooxoo"], ["triangle", "x..........."], ["tambourine", "...x.....x.."]],
		bass: ["1.....1.....", "1.....5..a..", "1.........5."], stab: ["x...........", "x.....x....."],
		chords: { minor: ["1 6 7 1", "1 7 6 7", "4 7 1 1", "1 6 4 5!", "1 1 6 7 1 7 4 5!"], major: ["1 5 6 4", "1 3 4 5", "6 4 1 5", "1 1 4 5"] }, isPlain: true, hand: 1.3,
		kinds: ["lick", "song", "wail"], basses: ["upright", "pick"], keys: ["acoustic", "twelve", "strat"], leads: ["howl", "strat"], arps: ["twelve", "strat"], pads: ["leslie", "mellotron", "strings"],
		mix: { all: 1.7, drums: 0.7, chords: 1.3, room: 2, echo: 1.5 },
	},
	{
		name: "arena", moods: ["draw", "end"], bar: 16, beat: 4, tempo: [122, 140], swing: 0, modes: ["mixolydian", "dorian"], isRock: true, grip: "power",
		grooves: [
			{ punch: FOUR, gate: BACKBEAT, hat: EIGHTHS },
			{ punch: "x.x...x.x.x.....", fat: BACKBEAT, open: "x...x...x...x..." },
			{ punch: "x.....x...x.....", gate: BACKBEAT, bigtom: "x..h..x..l..h.l.", cowbell: FOUR },
		],
		extras: [["cowbell", FOUR], ["tambourine", OFFBEAT], ["clap", BACKBEAT]],
		bass: ["1.1.1.1.1.1.1.1.", "1.1.1.1.1.1.5.7.", "1..1..1.1.1...8."], stab: ["x.oox.ox..x.oox.", "x.....x.x.......", "x..x..x.ooxoooxo", "xoxoxoxoxoxoxoxo"],
		chords: { mixolydian: ["1 1 1 1", "1 1 7 4", "1 1 4 7", "1/7 4 1/7 4"], dorian: ["1 1 1 1", "1 3 4 1", "1 1 3 4", "1/3 4 1/7 4"] }, isPlain: true,
		kinds: ["riff", "hook", "riff"], basses: ["pick"], keys: ["crunch"], leads: ["howl", "crunch"], arps: ["strat", "pulse"], pads: ["leslie", "brass"],
		mix: { drums: 0.75, chords: 2.2 },
	},
	{
		name: "prog", moods: ["fake", "phone", "draw"], bar: 14, beat: 4, tempo: [108, 134], swing: 0, modes: ["lydian", "mixolydian", "dorian"], isRock: true, grip: "power", isPedal: true,
		grooves: [
			{ punch: "x.....x...x...", fat: "....x.......x.", ride: "x.x.x.x.x.x.x." },
			{ punch: "x...x.....x...", crack: "..x.....x...xo", bigtom: "......h.h...l.", hat: "x.x.x.x.x.x.x." },
		],
		extras: [["tambourine", "....x.......x."], ["triangle", "x............."], ["bigtom", "..........h.ll"]],
		bass: ["1.1.1.1.1.1.1.", "1...1.5...8...", "1.....1...5.a."], stab: ["x.....x...x...", "x...x.....x.x."],
		chords: { lydian: ["1 2 1 2", "1 2 7 3", "1 1 2 6"], mixolydian: ["1 7 4 1", "1 4 7 1", "1 7 4 5"], dorian: ["1 4 7 1", "1 2 4 1", "1 7 4 1"] }, isPlain: true,
		kinds: ["dance", "falling", "song"], basses: ["pick"], keys: ["leslie", "crunch"], leads: ["moog", "howl", "flute"], arps: ["twelve", "piano"], pads: ["mellotron", "choir"],
		mix: { drums: 0.8, chords: 1.9, lead: 1.3, room: 1.6 },
	},
	{
		name: "gated", moods: ["lobby", "fake", "end"], bar: 16, beat: 4, tempo: [92, 118], swing: 0, modes: ["minor", "dorian"], isRock: true, grip: "power",
		grooves: [
			{ punch: "x.......x.......", gate: BACKBEAT, bigtom: "..........h.h.l.", hat8: SHAKE },
			{ punch: "x..x....x.......", gate: BACKBEAT, hat: EIGHTHS, conga: "...h..h....h..l." },
			{ kick8: "x.....x...x.....", rim: BACKBEAT, bigtom: "x..............l", shaker: EIGHTHS },
		],
		extras: [["bigtom", "..............hl"], ["shaker", RUN], ["clap", BACKBEAT]],
		bass: ["1.1.1.1.1.1.1.1.", "1..1..1.......8.", "1.......1.1.5..."], stab: ["x..x..x.........", "x.....x...x.....", "x..............."],
		chords: { minor: ["1 6 7 1", "1 1 6 7", "1 7 6 6", "6 7 1 5"], dorian: ["1 1 4 4", "1 7 1 4", "1 3 4 1"] }, isPlain: true, hand: 0.6,
		kinds: ["hook", "song", "morse"], basses: ["pick", "saw"], keys: ["crunch", "brass", "piano"], leads: ["moog", "howl", "choir"], arps: ["pulse", "epiano"], pads: ["choir", "strings", "mellotron"], isPedal: true,
		mix: { drums: 0.7, chords: 2, lead: 1.2, room: 2, echo: 1.4 },
	},
	{
		name: "strum", moods: ["lobby", "phone", "fake"], bar: 16, beat: 4, tempo: [80, 98], swing: 0.12, modes: ["major", "dorian", "minor"], isQuiet: true, isRock: true, grip: "open",
		grooves: [
			{ thud: "x.....x.x.......", brush: BACKBEAT, shaker: SHAKE },
			{ thud: "x..x....x..x....", rim: BACKBEAT, hat: EIGHTHS },
			{ thud: "x.......x.......", tambourine: BACKBEAT },
		],
		extras: [["tambourine", BACKBEAT], ["shaker", RUN], ["triangle", "x..............."]],
		bass: ["1.......5.......", "1.....1.1.....a.", "1.....5.8.....5."], stab: ["x...x.xx..x.x.xx", "x..x..x.x.x.x.x.", "x...x...x..xx.x."],
		chords: { major: ["1 5 6 4", "6 1 5 2", "1 4 1 5", "1 3 6 4", "1 2 4 1"], minor: ["1 3 7 4", "1 6 3 7", "1 7 6 7"], dorian: ["1 3 7 4", "1 4 1 4", "1 7 4 1"] }, isPlain: true, hand: 1.2,
		kinds: ["song", "lick", "talk"], basses: ["upright", "pick"], keys: ["acoustic", "twelve"], leads: ["strat", "mellotron", "flute"], arps: ["twelve", "strat"], pads: ["mellotron", "strings"],
		mix: { all: 1.3, drums: 0.7, chords: 1.5, lead: 1.1, room: 1.5 },
	},
	{
		name: "roadhouse", moods: ["lobby", "draw", "end"], bar: 16, beat: 4, tempo: [152, 172], swing: 0.1, modes: ["major"], isRock: true, grip: "open",
		grooves: [
			{ punch: "x.......x.......", fat: BACKBEAT, hat: EIGHTHS },
			{ punch: "x...x...x...x...", crack: "x.oxx.oxx.oxx.ox" },
			{ punch: "x.....x.x.......", fat: BACKBEAT, tambourine: EIGHTHS },
		],
		extras: [["tambourine", BACKBEAT], ["clap", BACKBEAT], ["shaker", RUN]],
		bass: ["1...3...5...3...", "1...5...1...5.a.", "1.1.1.1.5.5.5.a."], stab: ["....x.......x...", "x.....x...x.x...", "..x...x...x...x."],
		chords: { major: ["1 1 1 1 4 4 5 5", "1 4 5 4", "1 1 4 5", "1 5 4 1", "4 1 5 1"] }, isPlain: true,
		kinds: ["hook", "fanfare", "lick"], basses: ["pick", "upright"], keys: ["strat", "acoustic", "crunch"], leads: ["leslie", "strat", "accordion"], arps: ["strat"], pads: ["leslie"],
		mix: { drums: 0.75, chords: 1.8 },
	},
	{
		name: "desert", moods: ["lobby", "draw", "phone", "fake"], bar: 16, beat: 4, tempo: [66, 80], swing: 0, modes: ["hijaz", "phrygian"], isFilm: true, grip: "power", isPedal: true, hall: 4.5,
		grooves: [
			{ taiko: "h.....l...h.....", frame: "h..l..h.l..h..l." },
			{ taiko: "h..h..l.h..h..ll", doom: "x...............", frame: "h.llh.llh.llh.ll" },
			{ doom: "x.........x.....", taiko: "......l.l...h.ll", shaker: SHAKE },
		],
		extras: [["frame", "h..l..h...l.l..."], ["shaker", "..o...o...o...o."], ["doom", "x..............................."]],
		bass: ["1...............", "1.........1.....", "1.......1.....a."], stab: ["x...............", "x.........x.....", "x.....x........."],
		chords: { phrygian: ["1 1 2 1", "1 2 1 7", "1 1 6 7", "1 1 1 2"] }, isPlain: true,
		kinds: ["lament"], basses: ["sub", "reese"], keys: ["braam"], leads: ["singer", "duduk"], arps: ["kantele", "spiccato"], pads: ["celli", "monks"], drones: ["monks", "celli"],
		mix: { all: 0.8, chords: 1.4, lead: 1.2, echo: 0.8, room: 3 },
	},
	{
		name: "cosmos", moods: ["lobby", "phone", "fake"], bar: 12, beat: 4, tempo: [92, 112], swing: 0, modes: ["minor", "lydian", "major"], isFilm: true, isQuiet: true, hall: 5,
		grooves: [{ doom: "x...........", block: "o...o...o..." }, { doom: "x.......................", triangle: "o..........." }],
		extras: [["block", "o...o...o..."], ["triangle", "x......................."]],
		bass: ["1..........."], stab: ["x..........."],
		chords: { minor: ["6 7 1 1", "6 7 1 3", "1 6 3 7", "4 6 1 7"], major: ["4 5 6 6", "4 5 6 1", "1 3 4 4"], lydian: ["1 2 6 6", "1 1 2 2", "6 2 1 1"] }, isPlain: true,
		kinds: ["theme", "lament"], basses: ["sub", "celli"], keys: ["pipes"], leads: ["pipes", "piano", "strings", "singer"], arps: ["pipes", "piano"], pads: ["pipes", "strings", "choir"], drones: ["celli", "pipes"],
		mix: { all: 1.3, drums: 0.6, chords: 1.5, room: 3 },
	},
	{
		name: "battle", moods: ["draw", "fake", "end"], bar: 16, beat: 4, tempo: [118, 138], swing: 0, modes: ["minor"], isFilm: true, grip: "power", hall: 3,
		grooves: [
			{ taiko: "h..h..h.l..h..l.", march: "..o.oo..o.o.oooo" },
			{ taiko: "h.llh.llh.llh.hh", doom: "x.......x.......", march: BACKBEAT },
			{ doom: "x.......x.......", taiko: "l.l.l.l.l.l.hhhh" },
		],
		extras: [["taiko", "h.....h.....l.l."], ["march", "x.oox.oox.ooxxoo"], ["triangle", OFFBEAT]],
		bass: ["1..1..1.1..1..1.", "1.1.1.1.1.1.1.1.", "1.......1...1.a."], stab: ["x...............", "x.......x.......", "x.....x.....x..."],
		chords: { minor: ["1 6 3 7", "1 1 6 7", "6 7 1 1", "1 6 4 5!", "1 7 6 5!", "4 6 1 5!"] }, isPlain: true,
		kinds: ["theme", "fanfare"], basses: ["celli", "saw"], keys: ["braam", "brass"], leads: ["horns", "trumpet", "strings"], arps: ["spiccato"], pads: ["choir", "strings"], drones: ["celli"],
		mix: { all: 0.68, chords: 1.6, lead: 1.2, room: 2.2 },
	},
	{
		name: "quest", moods: ["lobby", "draw", "end"], bar: 12, beat: 3, tempo: [104, 126], swing: 0, modes: ["major", "mixolydian", "dorian"], isFilm: true, hall: 2.6,
		grooves: [
			{ taiko: "h..l..h..l.l", march: "x.ox.ox.oxoo" },
			{ taiko: "h.....h..l.l", tambourine: "...x.....x..", march: "xooxooxooxxx" },
		],
		extras: [["triangle", "x..........."], ["tambourine", "...x.....x.."], ["march", "x.ox.ox.oxoo"]],
		bass: ["1.....5.....", "1..1..5..5..", "1........5.a"], stab: ["x..x..x..x..", "x.....x..x.x", "x.xx.xx.xx.x"],
		chords: { major: ["1 4 1 5", "1 5 6 4", "1 3 4 5", "4 5 3 6"], mixolydian: ["1 7 4 1", "1 7 4 5", "1 5 7 4"], dorian: ["1 7 1 4", "1 3 7 4", "1 4 7 1"] }, isPlain: true,
		kinds: ["theme", "fanfare"], basses: ["celli", "tuba"], keys: ["brass", "spiccato"], leads: ["horns", "trumpet", "flute", "strings"], arps: ["spiccato", "pizz"], pads: ["strings", "horns", "choir"], drones: ["celli", "horns"],
		mix: { all: 1.12, drums: 0.8, chords: 1.4, lead: 1.2, room: 2 },
	},
];
