/** Sounds, made of plain waves so that there is nothing to load. */

import { recall, store } from "../../sana/web/ts/dom.ts";
import { play } from "./music.ts";
import type { Mood } from "./styles.ts";

const KEY = "kekkerit-kuuluu";
const LOUD = 0.22;
const MUSIC_LOUD = 0.14;


let audio: AudioContext | undefined;
let out: GainNode;
let hiss: AudioBuffer;
let stage: GainNode;
let mood: Mood | undefined;
/** heard is what a player wants to hear. */
export const heard = { music: true, sounds: true, ...recall<object>(KEY) };

/** wake starts the sound. Browsers let it start only when something is pressed. */
function wake(): void {
	if (audio) return void (audio.state !== "running" && audio.resume());
	audio = new AudioContext();
	out = new GainNode(audio, { gain: heard.sounds ? LOUD : 0 });
	out.connect(new DynamicsCompressorNode(audio)).connect(audio.destination);
	stage = new GainNode(audio, { gain: MUSIC_LOUD });
	stage.connect(new DynamicsCompressorNode(audio, { threshold: -14, ratio: 5, attack: 0.004, release: 0.12 })).connect(audio.destination);
	hiss = audio.createBuffer(1, audio.sampleRate / 2, audio.sampleRate);
	hiss.getChannelData(0).forEach((_, i, all) => (all[i] = Math.random() * 2 - 1));
	tune();
}
for (const type of ["pointerdown", "keydown"]) addEventListener(type, wake, { capture: true, passive: true });

/** tune plays the music of the mood, if it is wanted. */
function tune(wait?: number): void {
	if (audio) play(audio, stage, heard.music ? mood : undefined, wait);
}

/** setMood changes the music to fit what is on the screen, after so many seconds. */
export function setMood(to: Mood, wait?: number): void {
	mood = to;
	tune(wait);
}

/** hear turns the music or the sounds on or off. */
export function hear(what: keyof typeof heard, is: boolean): void {
	heard[what] = is;
	store(KEY, heard);
	if (audio) out.gain.setTargetAtTime(heard.sounds ? LOUD : 0, audio.currentTime, 0.02);
	tune();
}

/** duck makes room for a sound that is longer than others. */
function duck(seconds: number): void {
	if (!audio) return;
	stage.gain.setTargetAtTime(MUSIC_LOUD * 0.25, audio.currentTime, 0.03);
	stage.gain.setTargetAtTime(MUSIC_LOUD, audio.currentTime + seconds, 0.25);
}

// There is no music from a page that is not seen.
document.addEventListener("visibilitychange", () => void (document.hidden ? audio?.suspend() : audio?.resume()));

interface Note {
	at?: number;
	long?: number;
	to?: number;
	wave?: OscillatorType;
	loud?: number;
}

function faded(at: number, long: number, loud: number): GainNode {
	const gain = new GainNode(audio!, { gain: 0 });
	gain.gain.setValueAtTime(0, at);
	gain.gain.linearRampToValueAtTime(loud, at + 0.006);
	gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
	gain.connect(out);
	return gain;
}

function note(frequency: number, { at = 0, long = 0.14, to, wave = "triangle", loud = 0.8 }: Note = {}): void {
	if (!audio || !heard.sounds || document.hidden) return;
	const from = audio.currentTime + at;
	const tone = new OscillatorNode(audio, { type: wave, frequency });
	if (to) tone.frequency.exponentialRampToValueAtTime(to, from + long);
	tone.connect(faded(from, long, loud));
	tone.start(from);
	tone.stop(from + long);
}

function rush(from: number, to: number, long: number, loud = 0.5): void {
	if (!audio || !heard.sounds || document.hidden) return;
	const now = audio.currentTime;
	const noise = new AudioBufferSourceNode(audio, { buffer: hiss, loop: true });
	const band = new BiquadFilterNode(audio, { type: "bandpass", frequency: from, Q: 1.2 });
	band.frequency.exponentialRampToValueAtTime(to, now + long);
	noise.connect(band).connect(faded(now, long, loud));
	noise.start(now);
	noise.stop(now + long);
}

const step = (n: number) => 523.25 * 2 ** (n / 12);

/** SCALE has the steps that sound good in any order. */
const SCALE = [0, 2, 4, 7, 9];
const inScale = (n: number) => step(SCALE[n % SCALE.length] + 12 * Math.floor(n / SCALE.length));

/** Presses that follow each other soon go up the scale. */
const SOON = 700;
const HIGHEST = 9;
let pressedAt = 0;
let run = 0;

function tap(): void {
	const now = performance.now();
	run = now - pressedAt < SOON ? Math.min(run + 1, HIGHEST) : 0;
	pressedAt = now;
	const tone = inScale(run) * 0.75;
	note(tone, { to: tone * 1.4, long: 0.08, loud: 0.5 });
}

/** WEARS have a sound for each part of a look. */
const WEARS = {
	hat: () => (note(900, { to: 260, long: 0.16, wave: "sine", loud: 0.5 }), note(140, { at: 0.16, to: 70, long: 0.12, wave: "sine" })),
	face: () => (note(step(4), { to: step(12), long: 0.09, wave: "sine" }), note(step(12), { at: 0.08, long: 0.1, wave: "sine", loud: 0.5 })),
	fur: () => rush(300, 3000, 0.34, 0.6),
	thing: () => [0, 5, 9].forEach((n, i) => note(step(n), { at: i * 0.045, to: step(n + 4), long: 0.09, wave: "sine", loud: 0.6 })),
};

export const sound = {
	tap,
	wear: (part: keyof typeof WEARS) => WEARS[part](),
	roll: (n: number) => note(step(n), { long: 0.05, wave: "square", loud: 0.22 }),
	pluck: (n: number) => note(inScale(n), { long: 0.4, loud: 0.7 }),
	giggle: (n: number) => [0, 1, 2].forEach((i) => note(step(n + 7 + (i % 2) * 3), { at: i * 0.075, to: step(n + 12), long: 0.07, wave: "sine", loud: 0.7 })),
	boing: (n = 0) => note(step(n - 12), { to: step(n - 3), long: 0.16, wave: "sine", loud: 0.9 }),
	kick: () => (note(130, { to: 45, long: 0.2, wave: "sine", loud: 1 }), rush(900, 200, 0.12), note(step(-5), { at: 0.06, to: step(19), long: 0.45, wave: "sine", loud: 0.6 })),
	key: () => note(300, { to: 360, long: 0.05, loud: 0.35 }),
	hop: () => note(220, { to: 520, long: 0.13, wave: "sine" }),
	land: () => note(150, { to: 70, long: 0.09, wave: "sine" }),
	pop: (n = 0) => note(step(n - 5), { to: step(n + 7), long: 0.1, wave: "sine" }),
	join: () => [0, 7].forEach((n, i) => note(step(n), { at: i * 0.08, long: 0.16 })),
	leave: () => [7, 0].forEach((n, i) => note(step(n - 5), { at: i * 0.09, long: 0.16 })),
	tick: () => note(900, { long: 0.05, wave: "square", loud: 0.2 }),
	good: () => [0, 4, 7, 12].forEach((n, i) => note(step(n), { at: i * 0.07, long: 0.22 })),
	near: () => [3, 2].forEach((n, i) => note(step(n), { at: i * 0.1, long: 0.14 })),
	bad: () => note(180, { to: 110, long: 0.2, wave: "sawtooth", loud: 0.4 }),
	close: () => rush(1800, 200, 0.24),
	open: () => rush(250, 2400, 0.3),
	alarm: () => [0, 0.14, 0.28].forEach((at) => note(780, { at, long: 0.1, wave: "square", loud: 0.3 })),
	laugh: () => [9, 6, 4].forEach((n, i) => note(step(n), { at: i * 0.07, to: step(n - 3), long: 0.08, loud: 0.5 })),
	win: () => (duck(1.6), [0, 0, 0, 5, 4, 5, 9, 12].forEach((n, i) => note(step(n), { at: [0, 0.12, 0.24, 0.36, 0.6, 0.72, 0.84, 1][i], long: i === 7 ? 0.8 : 0.2, loud: 0.7 }))),
	drum: () => (duck(1.2), [0, 0.08, 0.16, 0.24, 0.32, 0.4].forEach((at) => note(120, { at, to: 80, long: 0.08, wave: "sine" }))),
};
