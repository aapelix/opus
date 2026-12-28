/** How the instruments of the tunes sound. All are made of waves and noise, so there is nothing to load. */

import type { Drum, Instrument } from "./styles.ts";

const { sin, exp, min, PI } = Math;
/** tone is a sine wave, where cycles tells how many times it has gone round. */
const tone = (cycles: number) => sin(2 * PI * cycles);
const square = (cycles: number) => (cycles % 1 < 0.5 ? 1 : -1);

interface Hit {
	long: number;
	loud: number;
	/** key is what it is tuned to, if it may be played in others. */
	key?: number;
	/** side is where it is from left to right, from -1 to 1. */
	side?: number;
	/** wave gives the sound at a time in seconds, where n is noise and h is noise without the low part. */
	wave: (t: number, n: number, h: number) => number;
}

export const DRUMS: Record<Drum, Hit> = {
	kick: { long: 0.3, loud: 0.95, wave: (t, n) => tone(48 * t + 9 * (1 - exp(-t * 28))) * exp(-t * 11) + n * 0.3 * exp(-t * 400) },
	boom: { long: 0.6, loud: 0.95, wave: (t, n) => tone(44 * t + 6 * (1 - exp(-t * 24))) * exp(-t * 5.5) + n * 0.2 * exp(-t * 300) },
	// A soft one of skin and a hard one.
	thud: { long: 0.35, loud: 0.8, wave: (t, n) => tone(62 * t + 1.6 * (1 - exp(-t * 30))) * exp(-t * 13) + n * 0.12 * exp(-t * 160) },
	punch: { long: 0.35, loud: 0.8, wave: (t, n) => Math.tanh(2.2 * tone(50 * t + 7 * (1 - exp(-t * 45))) * exp(-t * 10)) * 0.9 + n * 0.5 * exp(-t * 500) },
	kick8: { long: 0.16, loud: 0.5, wave: (t) => square(60 * t + 5 * (1 - exp(-t * 40))) * exp(-t * 18) },
	snare: { long: 0.2, loud: 0.42, wave: (t, n) => n * 0.6 * exp(-t * 24) + tone(190 * t) * 0.5 * exp(-t * 30) },
	crack: { long: 0.24, loud: 0.32, wave: (t, n, h) => Math.tanh(1.6 * (n * 0.5 + h * 0.25) * exp(-t * 17) + 1.2 * tone(215 * t + 0.6 * (1 - exp(-t * 60))) * exp(-t * 26)) },
	gate: { long: 0.34, loud: 0.3, wave: (t, n) => (n * 0.55 * (t < 0.24 ? 0.85 : exp(-(t - 0.24) * 70)) + tone(170 * t) * 0.5 * exp(-t * 18)) },
	march: { long: 0.13, loud: 0.45, wave: (t, n, h) => (h * 0.4 + n * 0.25) * exp(-t * 34) + tone(330 * t) * 0.35 * exp(-t * 60) },
	brush: { long: 0.22, loud: 0.5, wave: (t, n) => n * 0.35 * min(1, t * 45) * exp(-t * 17) },
	snare8: { long: 0.14, loud: 0.3, wave: (t, n) => Math.sign(n) * 0.6 * exp(-t * 22) },
	rim: { long: 0.07, loud: 0.4, wave: (t, _, h) => tone(1720 * t) * 0.5 * exp(-t * 90) + tone(490 * t) * 0.5 * exp(-t * 70) + h * 0.2 * exp(-t * 250) },
	clap: { long: 0.22, loud: 0.34, wave: (t, n, h) => (n * 0.4 + h * 0.4) * (t < 0.03 ? exp(-(t % 0.01) * 260) : exp(-(t - 0.03) * 26)) },
	snap: { long: 0.14, loud: 0.4, side: 0.2, wave: (t, _, h) => (h * 0.5 + tone(2300 * t) * 0.35) * (t < 0.012 ? 0.5 * exp(-t * 300) : exp(-(t - 0.012) * 55)) },
	hat: { long: 0.05, loud: 0.2, side: 0.2, wave: (t, _, h) => h * 0.5 * exp(-t * 90) },
	open: { long: 0.2, loud: 0.2, side: 0.2, wave: (t, _, h) => h * 0.4 * exp(-t * 18) },
	ride: { long: 0.5, loud: 0.13, side: 0.3, wave: (t, _, h) => (h * 0.25 + square(3140 * t) * 0.1 + square(4270 * t) * 0.1) * (0.6 * exp(-t * 60) + 0.4 * exp(-t * 8)) },
	hat8: { long: 0.04, loud: 0.12, side: 0.2, wave: (t, n) => Math.sign(n) * exp(-t * 90) },
	crash: { long: 1.4, loud: 0.24, side: -0.2, wave: (t, _, h) => h * 0.5 * exp(-t * 3.4) },
	// Two for rock: a snare in a hall, and a tom whose echo is cut short.
	fat: { long: 0.42, loud: 0.36, wave: (t, n, h) => Math.tanh((n * 0.6 + h * 0.2) * exp(-t * 20) + n * 0.22 * exp(-t * 8) + 1.3 * tone(182 * t + 0.7 * (1 - exp(-t * 50))) * exp(-t * 20)) },
	bigtom: { long: 0.5, loud: 0.42, key: 58, wave: (t, n) => Math.tanh(1.7 * tone(104 * t + 2.8 * (1 - exp(-t * 18))) * exp(-t * 7) + n * 0.3 * exp(-t * 90)) + n * 0.16 * (t < 0.3 ? 1 : exp(-(t - 0.3) * 60)) },
	tom: { long: 0.35, loud: 0.45, key: 58, wave: (t, n) => tone(116 * t + 2.5 * (1 - exp(-t * 20))) * exp(-t * 11) + n * 0.15 * exp(-t * 120) },
	conga: { long: 0.24, loud: 0.3, key: 60, side: -0.35, wave: (t, n) => tone(262 * t + 0.9 * (1 - exp(-t * 70))) * exp(-t * 19) + n * 0.2 * exp(-t * 220) },
	agogo: { long: 0.25, loud: 0.13, key: 72, side: 0.35, wave: (t) => (tone(523.25 * t) + 0.5 * tone(1420 * t) + 0.3 * tone(2210 * t)) * exp(-t * 17) },
	cowbell: { long: 0.22, loud: 0.13, side: 0.4, wave: (t) => (square(540 * t) + square(800 * t)) * 0.5 * exp(-t * 19) },
	clave: { long: 0.07, loud: 0.26, side: 0.3, wave: (t) => (tone(2093 * t) + 0.2 * tone(4900 * t)) * exp(-t * 70) },
	guiro: { long: 0.16, loud: 0.13, side: -0.3, wave: (t, _, h) => h * 0.5 * (square(95 * t) > 0 ? 1 : 0.1) * min(1, t * 12) * exp(-t * 7) },
	shaker: { long: 0.07, loud: 0.18, side: -0.4, wave: (t, _, h) => h * 0.5 * min(1, t * 90) * exp(-t * 48) },
	block: { long: 0.08, loud: 0.24, side: -0.4, wave: (t) => (tone(1046 * t) + tone(2510 * t) * 0.4) * exp(-t * 62) },
	tambourine: { long: 0.18, loud: 0.16, side: 0.4, wave: (t, _, h) => h * 0.5 * exp(-t * 24) * (0.65 + 0.35 * tone(36 * t)) },
	triangle: { long: 0.9, loud: 0.07, side: 0.45, wave: (t) => (tone(4186 * t) + 0.6 * tone(6790 * t) + 0.35 * tone(9870 * t)) * exp(-t * 6) },
	impact: { long: 1.2, loud: 0.6, wave: (t, n) => (tone(38 * t + 8 * (1 - exp(-t * 11))) * exp(-t * 4) + n * 0.18 * exp(-t * 8)) * min(1, (1.2 - t) * 8) },
	// Three for films: a barrel hit with sticks, a frame drum with jingles, and one that is more felt than heard.
	taiko: { long: 1, loud: 0.62, key: 48, wave: (t, n) => Math.tanh(1.5 * tone(66 * t + 2.6 * (1 - exp(-t * 26))) * exp(-t * 6)) + 0.35 * tone(149 * t) * exp(-t * 15) + n * 0.35 * exp(-t * 90) },
	frame: { long: 0.5, loud: 0.36, key: 60, side: 0.25, wave: (t, n, h) => tone(128 * t + 0.8 * (1 - exp(-t * 60))) * exp(-t * 11) + n * 0.25 * exp(-t * 130) + h * 0.12 * exp(-t * 20) },
	doom: { long: 2.4, loud: 0.6, wave: (t, n) => Math.tanh(1.8 * tone(36 * t + 5 * (1 - exp(-t * 10))) * exp(-t * 2.1)) + n * 0.14 * exp(-t * 14) },
};

/** Voice is how an instrument with keys sounds. */
export interface Voice {
	/** loud brings it to the level of the others. */
	loud: number;
	/** waves have the form, how many times the frequency, and how loud. */
	waves: [OscillatorType, number, number][];
	/** rise is how many seconds it takes to come in, and fall to fade when it is not held. */
	rise?: number;
	fall: number;
	isHeld?: boolean;
	/** cut has the places that the filter goes through, and ring how much it rings. */
	cut?: number[];
	/** pace is how many seconds it takes from one place to the next, if not the usual. */
	pace?: number;
	/** vowel has the places that a throat makes louder, and how loud each is. */
	vowel?: [number, number][];
	ring?: number;
	/** shiver is how much the key wavers. */
	shiver?: number;
	/** bend is a wave that bends the others, as in a bell: how many times the frequency, how much, and how fast it fades. */
	bend?: [number, number, number];
	/** pluck is how bright a plucked string is, from 0 to 1. */
	pluck?: number;
	/** pick is where the string is picked, as a part of its length. That takes some of the overtones away. */
	pick?: number;
	/** drive is how much the amplifier distorts. */
	drive?: number;
	/** isWide has two players, one on each side. */
	isWide?: boolean;
	/** isBent bends up to a note that has a grace, and isTwin has another string an octave up beside each. */
	isBent?: boolean;
	isTwin?: boolean;
	/** slide is from how many cents above the key it comes. */
	slide?: number;
	/** strum is how many seconds there are between the notes of a chord. */
	strum?: number;
	/** breath is how much of the air is heard. */
	breath?: number;
}

export const VOICES: Record<Instrument, Voice> = {
	saw: { loud: 1, waves: [["sawtooth", 1, 0.6], ["square", 1, 0.35], ["sine", 1, 0.6]], fall: 0.22, isHeld: true, cut: [1500, 260] },
	acid: { loud: 1.2, waves: [["sawtooth", 1, 0.8], ["sine", 1, 0.5]], fall: 0.16, isHeld: true, cut: [2600, 260], ring: 9 },
	sub: { loud: 1.15, waves: [["sine", 1, 1], ["triangle", 2, 0.25]], fall: 0.3, isHeld: true, slide: 700 },
	tuba: { loud: 1.35, waves: [["triangle", 1, 1], ["sawtooth", 1, 0.3]], rise: 0.025, fall: 0.14, isHeld: true, cut: [420, 800, 380] },
	upright: { loud: 1.8, waves: [["sine", 1, 0.8], ["triangle", 1, 0.4]], fall: 0.4, pluck: 0.25 },
	slap: { loud: 1.9, waves: [["sine", 1, 0.7], ["sawtooth", 1, 0.35]], fall: 0.26, cut: [3600, 300], pluck: 1 },
	reese: { loud: 1, waves: [["sawtooth", 0.993, 0.5], ["sawtooth", 1.007, 0.5], ["sine", 1, 0.5]], fall: 0.3, isHeld: true, cut: [700, 420] },
	rubber: { loud: 2.2, waves: [["sine", 1, 1]], fall: 0.45, bend: [1, 2, 0.12] },

	pick: { loud: 1, waves: [["sine", 1, 0.5]], fall: 0.14, isHeld: true, cut: [2800, 1100], ring: 1, pluck: 0.9, pick: 0.12, drive: 1.6 },

	stabs: { loud: 1, waves: [["sawtooth", 1, 0.5], ["sawtooth", 1.006, 0.5]], fall: 0.2, isHeld: true, cut: [3200, 700] },
	epiano: { loud: 0.75, waves: [["sine", 1, 1]], fall: 0.9, bend: [1, 1.6, 0.25], strum: 0.004 },
	organ: { loud: 0.6, waves: [["sine", 1, 0.7], ["sine", 2, 0.5], ["sine", 3, 0.3], ["sine", 4, 0.15]], fall: 0.05, isHeld: true, shiver: 5 },
	piano: { loud: 0.8, waves: [["triangle", 1, 1], ["sawtooth", 1.002, 0.35]], fall: 0.6, cut: [5200, 900], strum: 0.004 },
	accordion: { loud: 1.3, waves: [["sawtooth", 0.996, 0.4], ["sawtooth", 1.005, 0.4], ["square", 2, 0.12]], rise: 0.03, fall: 0.07, isHeld: true, cut: [2400] },
	brass: { loud: 0.95, waves: [["sawtooth", 1, 0.5], ["sawtooth", 1.004, 0.5]], rise: 0.02, fall: 0.12, isHeld: true, cut: [500, 3400, 1500] },
	clav: { loud: 2.7, waves: [["sawtooth", 1, 0.25]], fall: 0.2, cut: [4600, 1500], pluck: 1 },
	nylon: { loud: 2.4, waves: [], fall: 0.9, pluck: 0.45, strum: 0.017 },
	strings: { loud: 1.2, waves: [["sawtooth", 0.995, 0.5], ["sawtooth", 1.005, 0.5]], rise: 0.16, fall: 0.4, isHeld: true, cut: [900, 1900], shiver: 4 },
	choir: { loud: 1, waves: [["triangle", 0.994, 0.5], ["triangle", 1.006, 0.5], ["sine", 2, 0.2]], rise: 0.09, fall: 0.3, isHeld: true, shiver: 6 },
	pizz: { loud: 3.2, waves: [["triangle", 1, 0.25]], fall: 0.24, pluck: 0.3 },

	crunch: { loud: 0.62, waves: [], fall: 0.16, isHeld: true, cut: [5200, 4400], ring: 1.8, pluck: 1, pick: 0.08, drive: 6, strum: 0.009, isWide: true },
	acoustic: { loud: 0.85, waves: [], fall: 1.1, pluck: 0.8, pick: 0.17, strum: 0.014 },
	twelve: { loud: 0.62, waves: [], fall: 1.5, pluck: 0.85, pick: 0.14, strum: 0.016, isTwin: true },
	leslie: { loud: 0.75, waves: [["sine", 0.5, 0.35], ["sine", 1, 0.6], ["sine", 1.5, 0.35], ["sine", 2, 0.3], ["sine", 4, 0.12]], fall: 0.06, isHeld: true, cut: [3400], ring: 0.7, drive: 1.5, shiver: 13 },
	mellotron: { loud: 1.05, waves: [["triangle", 0.996, 0.6], ["sawtooth", 1.005, 0.25], ["triangle", 2.003, 0.15]], rise: 0.07, fall: 0.3, isHeld: true, cut: [1500, 2200], ring: 0.7, shiver: 11, breath: 0.05 },

	marimba: { loud: 1, waves: [["sine", 1, 1], ["sine", 4, 0.3], ["triangle", 2, 0.15]], fall: 0.42 },
	pulse: { loud: 1, waves: [["square", 1, 0.45], ["square", 1.005, 0.3]], fall: 0.2, isHeld: true, cut: [4200, 1900], shiver: 5 },
	whistle: { loud: 0.8, waves: [["sine", 1, 1], ["triangle", 2, 0.12]], fall: 0.12, isHeld: true, shiver: 7, breath: 0.12 },
	vibes: { loud: 1, waves: [["triangle", 1, 0.9], ["sine", 3, 0.25]], fall: 0.7, shiver: 7 },
	saws: { loud: 1, waves: [["sawtooth", 1, 0.45], ["sawtooth", 1.008, 0.45], ["square", 0.5, 0.2]], fall: 0.16, isHeld: true, cut: [5200, 2100], shiver: 4 },
	steel: { loud: 0.9, waves: [["sine", 1, 0.9], ["sine", 2, 0.55], ["sine", 3.01, 0.22]], fall: 0.5, bend: [2, 0.7, 0.08] },
	kantele: { loud: 2.7, waves: [], fall: 1.6, pluck: 0.85, strum: 0.022 },
	bell: { loud: 0.75, waves: [["sine", 1, 1]], fall: 1.2, bend: [3.5, 1.4, 0.5] },
	clarinet: { loud: 0.8, waves: [["square", 1, 0.7]], rise: 0.025, fall: 0.08, isHeld: true, cut: [1100, 1900], shiver: 7 },
	trumpet: { loud: 0.9, waves: [["sawtooth", 1, 0.8], ["square", 1, 0.15]], rise: 0.018, fall: 0.09, isHeld: true, cut: [900, 4200, 2600], shiver: 8 },
	chip: { loud: 1, waves: [["square", 1, 0.5], ["square", 2, 0.12]], fall: 0.05, isHeld: true, shiver: 6 },
	guitar: { loud: 3, waves: [["sawtooth", 1, 0.12]], fall: 0.5, cut: [5200, 1400], pluck: 1, strum: 0.012 },
	flute: { loud: 0.72, waves: [["sine", 1, 0.9], ["triangle", 1.002, 0.25], ["sine", 2, 0.1]], rise: 0.045, fall: 0.12, isHeld: true, shiver: 8, breath: 0.25 },
	musicbox: { loud: 0.8, waves: [["sine", 2, 0.9], ["sine", 6.2, 0.18]], fall: 0.8, bend: [5, 0.5, 0.06] },
	melodica: { loud: 1, waves: [["square", 1, 0.4], ["sawtooth", 1.004, 0.4]], rise: 0.03, fall: 0.07, isHeld: true, cut: [2100], shiver: 6, breath: 0.08 },
	strat: { loud: 0.95, waves: [], fall: 0.9, cut: [5200, 2900], ring: 1, pluck: 0.9, pick: 0.21, drive: 0.9, shiver: 9, strum: 0.01, isBent: true },
	howl: { loud: 0.62, waves: [], fall: 0.22, isHeld: true, cut: [2700, 3500, 2500], ring: 1.6, pluck: 1, pick: 0.1, drive: 9, shiver: 22, isBent: true },
	moog: { loud: 0.95, waves: [["sawtooth", 1, 0.6], ["square", 0.998, 0.3]], rise: 0.01, fall: 0.16, isHeld: true, cut: [700, 3600, 1700], ring: 5, shiver: 12, slide: -200 },
	glass: { loud: 2.4, waves: [["triangle", 1, 0.8], ["square", 2, 0.08]], fall: 0.16 },

	braam: { loud: 1.25, waves: [["sawtooth", 0.5, 0.5], ["sawtooth", 0.996, 0.5], ["sawtooth", 1.005, 0.5], ["square", 0.25, 0.3]], rise: 0.05, fall: 1.4, isHeld: true, cut: [180, 2200, 420], pace: 0.32, ring: 1.2, drive: 2 },
	monks: { loud: 2.6, waves: [["sawtooth", 0.996, 0.5], ["sawtooth", 1.004, 0.5], ["sawtooth", 0.5, 0.35]], rise: 0.5, fall: 1.2, isHeld: true, vowel: [[420, 1], [800, 0.5], [2500, 0.12]], shiver: 5 },
	celli: { loud: 1.1, waves: [["sawtooth", 0.996, 0.5], ["sawtooth", 1.004, 0.5], ["sine", 1, 0.3]], rise: 0.22, fall: 0.7, isHeld: true, cut: [420, 950], pace: 0.4, ring: 0.8, shiver: 5 },
	pipes: { loud: 0.55, waves: [["sine", 1, 0.8], ["sine", 2, 0.45], ["sine", 3, 0.15], ["sine", 4.01, 0.25], ["sine", 8, 0.06]], rise: 0.035, fall: 0.35, isHeld: true, breath: 0.03 },
	spiccato: { loud: 2.2, waves: [["sawtooth", 0.996, 0.5], ["sawtooth", 1.004, 0.5]], rise: 0.012, fall: 0.2, cut: [3000, 900], ring: 1 },
	singer: { loud: 3, waves: [["sawtooth", 1, 0.7], ["triangle", 1.003, 0.5]], rise: 0.12, fall: 0.45, isHeld: true, vowel: [[720, 1], [1250, 0.6], [2900, 0.22]], shiver: 32, breath: 0.05, isBent: true },
	duduk: { loud: 0.75, waves: [["square", 1, 0.4], ["triangle", 1, 0.6], ["sawtooth", 1.003, 0.15]], rise: 0.09, fall: 0.25, isHeld: true, cut: [700, 1500], pace: 0.15, ring: 1.4, shiver: 20, breath: 0.16, isBent: true },
	horns: { loud: 1.1, waves: [["sawtooth", 0.997, 0.5], ["sawtooth", 1.003, 0.5], ["triangle", 1, 0.4]], rise: 0.06, fall: 0.3, isHeld: true, cut: [380, 1500, 1000], pace: 0.12, ring: 0.8, shiver: 5 },
};

/** drumOf makes the sound of a drum. */
export function drumOf(audio: BaseAudioContext, drum: Drum): AudioBuffer {
	const { long, wave } = DRUMS[drum];
	const buffer = audio.createBuffer(1, long * audio.sampleRate, audio.sampleRate);
	let last = 0;
	buffer.getChannelData(0).forEach((_, i, all) => {
		const noise = Math.random() * 2 - 1;
		all[i] = wave(i / audio.sampleRate, noise, noise - last) * min(1, (all.length - i) / 200);
		last = noise;
	});
	return buffer;
}

/** stringOf plucks a string at a place: noise that goes round and round, and gets softer each time. It gives its true frequency too. */
export function stringOf(audio: BaseAudioContext, frequency: number, bright: number, place = 0): { buffer: AudioBuffer; frequency: number } {
	const { sampleRate } = audio;
	const round = Math.round(sampleRate / frequency - 0.5);
	const buffer = audio.createBuffer(1, sampleRate * 2.5, sampleRate);
	const all = buffer.getChannelData(0);
	let soft = 0;
	const back = Math.round(place * round);
	// A pick pulls the string to a corner, which has more of the key in it than noise does.
	const wave = (i: number) => (back ? 1.6 * (1 - (2 * i) / round) + 0.35 * (Math.random() * 2 - 1) : Math.random() * 2 - 1);
	for (let i = 0; i < round; i++) all[i] = soft += (wave(i) - soft) * (0.1 + 0.9 * bright);
	const first = all.slice(0, round);
	if (back) for (let i = 0; i < round; i++) all[i] = 0.7 * (first[i] - first[(i - back + round) % round]);
	// A high string goes round more often, so it keeps more each time.
	const keep = 0.001 ** (round / (sampleRate * 2.6));
	for (let i = round; i < all.length; i++) all[i] = keep * 0.5 * (all[i - round] + all[Math.max(0, i - round - 1)]);
	return { buffer, frequency: sampleRate / (round + 0.5) };
}

/** ampOf is the curve of an amplifier, for a sound three times as loud as fits it. The more it drives, the longer a note stays as loud. */
export const ampOf = (drive: number) => Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(3 * drive * (i / 1024 - 1)) / Math.tanh(drive));

/** roomOf is the echo of a room that lasts so many seconds, a little different on each side. */
export function roomOf(audio: BaseAudioContext, long: number): AudioBuffer {
	const buffer = audio.createBuffer(2, audio.sampleRate * long, audio.sampleRate);
	for (const side of [0, 1]) {
		let soft = 0;
		buffer.getChannelData(side).forEach((_, i, all) => (all[i] = (soft += (Math.random() * 2 - 1 - soft) * 0.45) * exp((-6.5 * i) / all.length)));
	}
	return buffer;
}
