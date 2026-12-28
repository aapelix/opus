/** Plays the tunes. */

import { ampOf, DRUMS, drumOf, roomOf, stringOf, VOICES, type Voice } from "./instruments.ts";
import { shuffled } from "../src/ideas.ts";
import { STYLES, type Drum, type Instrument, type Mood, type Style } from "./styles.ts";
import { compose, type Note, type Part, type Tune } from "./tune.ts";

/** AHEAD is how many seconds of notes are given to the browser at a time, so that a busy page does not break the beat. */
const AHEAD = 0.4;
const OFTEN = 80;
const FADE = 0.35;
/** HURRY is how much faster it goes when the time is running out. */
const HURRY = 1.14;
/** OPEN is a filter that lets everything through, and SHUT one that lets only the low through. */
const OPEN = 18_000;
const SHUT = 500;

/** PARTS tell how loud each part is, how much of it echoes, how much the room answers, and its side. */
const PARTS: Record<Exclude<Part, "drums" | "extras" | "rise">, { loud: number; echo?: number; room?: number; side?: number; isSoft?: boolean; group: "bass" | "chords" | "lead" }> = {
	bass: { group: "bass", loud: 0.42, isSoft: true },
	stab: { group: "chords", loud: 0.15, room: 0.3, side: 0.15, isSoft: true },
	pad: { group: "chords", loud: 0.115, room: 0.4, side: -0.1, isSoft: true },
	arp: { group: "chords", loud: 0.14, echo: 0.35, side: -0.35 },
	lead: { group: "lead", loud: 0.3, echo: 0.35, room: 0.2 },
	second: { group: "lead", loud: 0.25, echo: 0.2, room: 0.3, side: -0.3 },
	riff: { group: "lead", loud: 0.2, echo: 0.4, room: 0.3, side: 0.35 },
	solo: { group: "lead", loud: 0.27, echo: 0.3, room: 0.2, side: 0.1 },
	drone: { group: "bass", loud: 0.3, room: 0.25 },
};

/** WIDE is how far on the sides two players of the same part are. */
const WIDE = 0.65;
/** BEND is about how many seconds it takes to bend a string. */
const BEND = 0.05;
/** GRACE is how many seconds a grace note takes. */
const GRACE = 0.065;
/** TAKES is how many times each short drum is recorded, so that no two hits in a row need be the same. */
const TAKES = 3;
/** SMALL is how many seconds the usual room echoes. */
const SMALL = 0.7;

/** Sung is how some keys are played: hit is how hard, from 0 to 1, from the key a string is bent from, and take which of two players it is. */
interface Sung {
	isUp?: boolean;
	hit?: number;
	from?: number;
	take?: number;
}

/** KICKS are the drums that the soft parts of a club tune give way to. */
const KICKS: Drum[] = ["kick", "boom", "punch"];

/** CENT is how much faster a sound goes when it is a cent higher. */
const CENT = Math.LN2 / 1200;
const hertz = (key: number) => 440 * 2 ** ((key - 69) / 12);

/** Shelf has the sounds that are made once, each when it is first needed. */
class Shelf {
	private audio: BaseAudioContext;
	private drums = new Map<string, AudioBuffer>();
	private strings = new Map<string, ReturnType<typeof stringOf>>();
	private amps = new Map<number, Float32Array<ArrayBuffer>>();
	private rooms = new Map<number, AudioBuffer>();
	readonly noise: AudioBuffer;

	constructor(audio: BaseAudioContext) {
		this.audio = audio;
		this.noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
		this.noise.getChannelData(0).forEach((_, i, all) => (all[i] = Math.random() * 2 - 1));
	}

	room(long = SMALL): AudioBuffer {
		if (!this.rooms.has(long)) this.rooms.set(long, roomOf(this.audio, long));
		return this.rooms.get(long)!;
	}

	drum(drum: Drum, take: number): AudioBuffer {
		const id = `${drum} ${take}`;
		if (!this.drums.has(id)) this.drums.set(id, drumOf(this.audio, drum));
		return this.drums.get(id)!;
	}

	/** string gives a string near the key. Four keys share one. */
	string(key: number, bright: number, place?: number, take = 0): ReturnType<typeof stringOf> {
		const near = 4 * Math.round(key / 4);
		const id = [near, bright, place, take].join(" ");
		if (!this.strings.has(id)) this.strings.set(id, stringOf(this.audio, hertz(near), bright, place));
		return this.strings.get(id)!;
	}

	amp(drive: number): Float32Array<ArrayBuffer> {
		if (!this.amps.has(drive)) this.amps.set(drive, ampOf(drive));
		return this.amps.get(drive)!;
	}
}

const shelves = new WeakMap<BaseAudioContext, Shelf>();
function shelfOf(audio: BaseAudioContext): Shelf {
	if (!shelves.has(audio)) shelves.set(audio, new Shelf(audio));
	return shelves.get(audio)!;
}

/** Band plays notes into an output. */
export class Band {
	readonly out: GainNode;
	private audio: BaseAudioContext;
	private shelf: Shelf;
	/** soft gives way to the kick drum, and lid shuts and opens on what is in it. */
	private soft: GainNode;
	private lid: BiquadFilterNode;
	private drums: GainNode;
	private isClub: boolean;
	private hand: number;
	private mix: NonNullable<Style["mix"]>;
	private echo: DelayNode;
	private room: ConvolverNode;
	private seats = new Map<string, AudioNode>();

	constructor(audio: BaseAudioContext, to: AudioNode, { tempo, style }: Tune) {
		this.audio = audio;
		this.mix = style.mix ?? {};
		this.isClub = !!style.isClub;
		this.hand = style.hand ?? 1;
		this.shelf = shelfOf(audio);
		const { all = 1, tone, drums = 1 } = this.mix;
		this.out = new GainNode(audio, { gain: all });
		if (tone) this.out.connect(new BiquadFilterNode(audio, { type: "lowpass", frequency: tone })).connect(to);
		else this.out.connect(to);
		this.drums = new GainNode(audio, { gain: drums });
		this.drums.connect(this.out);
		this.lid = new BiquadFilterNode(audio, { type: "lowpass", frequency: OPEN, Q: 1 });
		this.lid.connect(this.out);
		this.soft = new GainNode(audio);
		this.soft.connect(this.lid);
		this.echo = new DelayNode(audio, { delayTime: 45 / tempo, maxDelayTime: 1 });
		const again = new GainNode(audio, { gain: 0.34 });
		this.echo.connect(new BiquadFilterNode(audio, { type: "lowpass", frequency: 2400 })).connect(again).connect(this.echo);
		again.connect(this.out);
		this.room = new ConvolverNode(audio, { buffer: this.shelf.room(style.hall) });
		this.room.connect(this.out);
		// A band has its drums in the same room.
		this.drums.connect(new GainNode(audio, { gain: 0.12 * this.hand * (this.mix.room ?? 1) })).connect(this.room);
	}

	/** play sounds a note at a time, when a step takes so many seconds. */
	play({ part, sound, keys, long, loud, late = 0, isUp, grace }: Note, on: number, step: number): void {
		const at = on + late;
		if (sound === "wind") return this.rise(at, long * step);
		if (sound in DRUMS) return this.hit(sound as Drum, keys[0], loud, at);
		const { loud: most, group } = PARTS[part as keyof typeof PARTS];
		const voice = VOICES[sound as Instrument];
		const much = loud * most * (this.mix[group] ?? 1);
		const isShort = grace && !voice.isBent;
		if (isShort) this.sing(voice, [grace], at, GRACE, much * 0.6, this.seat(part as keyof typeof PARTS));
		const all = voice.isTwin ? keys.flatMap((key) => [key, key + 12]) : keys;
		const sung = { isUp, hit: Math.min(1, loud), from: isShort ? undefined : grace };
		const sides = voice.isWide ? [-WIDE, WIDE] : [undefined];
		sides.forEach((side, take) => this.sing(voice, all, (isShort ? at + GRACE : at) + take * Math.abs(this.stray(0.012)), long * step * 0.92, much, this.seat(part as keyof typeof PARTS, side), { ...sung, take }));
	}

	/** stray gives a random number around 0, which is more the more the players stray. */
	private stray(much: number): number {
		return (Math.random() - 0.5) * 2 * much * this.hand;
	}

	/** seat gives where the sound of a part goes: its side, the echo and the room. */
	private seat(part: keyof typeof PARTS, side = PARTS[part].side ?? 0): AudioNode {
		const id = `${part} ${side}`;
		const known = this.seats.get(id);
		if (known) return known;
		const { echo, room, isSoft } = PARTS[part];
		const seat = new StereoPannerNode(this.audio, { pan: side });
		seat.connect(isSoft ? this.soft : this.out);
		if (echo) seat.connect(new GainNode(this.audio, { gain: echo * (this.mix.echo ?? 1) })).connect(this.echo);
		if (room) seat.connect(new GainNode(this.audio, { gain: room * (this.mix.room ?? 1) })).connect(this.room);
		this.seats.set(id, seat);
		return seat;
	}

	private side(side: number): AudioNode {
		if (!side) return this.drums;
		const id = String(side);
		if (!this.seats.has(id)) {
			const seat = new StereoPannerNode(this.audio, { pan: side });
			seat.connect(this.drums);
			this.seats.set(id, seat);
		}
		return this.seats.get(id)!;
	}

	private hit(drum: Drum, key: number | undefined, loud: number, at: number): void {
		const { audio } = this;
		const { loud: most, side = 0, key: own, long } = DRUMS[drum];
		const playbackRate = (key && own ? hertz(key) / hertz(own) : 1) * (1 + this.stray(0.015));
		const take = this.hand && long < 0.3 ? Math.floor(Math.random() * TAKES) : 0;
		const hit = new AudioBufferSourceNode(audio, { buffer: this.shelf.drum(drum, take), playbackRate });
		hit.connect(new GainNode(audio, { gain: loud * most })).connect(this.side(side));
		hit.start(at);
		if (!this.isClub || !KICKS.includes(drum)) return;
		const { gain } = this.soft;
		gain.setValueAtTime(1, at);
		gain.linearRampToValueAtTime(0.45, at + 0.015);
		gain.linearRampToValueAtTime(1, at + 0.19);
	}

	/** rise lets a wind blow up, and lifts the lid on the chords. */
	private rise(at: number, long: number): void {
		const { audio, lid } = this;
		lid.frequency.setValueAtTime(SHUT, at);
		lid.frequency.exponentialRampToValueAtTime(OPEN, at + long);
		const wind = new AudioBufferSourceNode(audio, { buffer: this.shelf.noise, loop: true });
		const band = new BiquadFilterNode(audio, { type: "bandpass", frequency: 300, Q: 1.4 });
		band.frequency.setValueAtTime(300, at);
		band.frequency.exponentialRampToValueAtTime(7000, at + long);
		const gain = new GainNode(audio, { gain: 0 });
		gain.gain.setValueAtTime(0.001, at);
		gain.gain.exponentialRampToValueAtTime(0.2, at + long * 0.96);
		gain.gain.linearRampToValueAtTime(0, at + long);
		wind.connect(band).connect(gain).connect(this.out);
		wind.start(at);
		wind.stop(at + long);
	}

	/** sing plays keys with a voice. The softer they are hit, from 0 to 1, the darker they sound. */
	private sing(voice: Voice, all: number[], at: number, long: number, loud: number, to: AudioNode, { isUp, hit = 1, from, take }: Sung = {}): void {
		const { audio } = this;
		const { waves, rise = 0.008, fall, isHeld, cut, pace = 0.07, vowel, ring = 2, strum = 0, breath, drive } = voice;
		// No string is quite in tune.
		const keys = all.map((key, i) => ({ key: key + this.stray(0.04), at: at + strum * (isUp ? all.length - 1 - i : i) }));
		const most = loud * voice.loud;
		const env = new GainNode(audio, { gain: 0 });
		const end = isHeld ? at + long + fall : at + fall * 1.6;
		env.gain.setValueAtTime(0, at);
		env.gain.linearRampToValueAtTime(most, at + rise);
		if (isHeld) env.gain.setTargetAtTime(most * 0.7, at + rise, 0.08);
		env.gain.setTargetAtTime(0, isHeld ? Math.max(at + long, at + rise) : at + rise, fall / 4);
		env.connect(to);
		let into: AudioNode = env;
		if (cut) {
			const bright = 0.55 + 0.45 * hit;
			const filter = new BiquadFilterNode(audio, { type: "lowpass", frequency: cut[0] * bright, Q: ring });
			cut.slice(1).forEach((place, i) => filter.frequency.setTargetAtTime(place * bright, at + i * pace, cut.length > 2 ? pace / 2 : pace));
			filter.connect(env);
			into = filter;
		}
		if (vowel) into = this.throat(vowel, into);
		if (drive) into = this.amp(drive, 0.9 * hertz(Math.min(...all)), into);
		if (voice.pluck) for (const { key, at } of keys) this.pluck(key, voice, at, end, drive ? into : env, from, take);
		if (breath) this.breathe(hertz(all[0]), breath, at, end, env);
		if (waves.length) this.swing(voice, keys, at, end, into, from);
	}

	/** swing starts the waves of a voice. */
	private swing({ waves, shiver, bend, slide }: Voice, keys: { key: number; at: number }[], at: number, end: number, to: AudioNode, from?: number): void {
		const { audio } = this;
		const wavers = shiver && end - at > 0.45 ? this.shiver(shiver, at, end) : undefined;
		const bends = keys.map(({ key, at }) => bend && this.bend(hertz(key), bend, at, end));
		for (const [type, times, part] of waves) {
			const sum = new GainNode(audio, { gain: part });
			sum.connect(to);
			keys.forEach(({ key, at }, i) => {
				const wave = new OscillatorNode(audio, { type, frequency: hertz(key) * times });
				wavers?.connect(wave.detune);
				bends[i]?.connect(wave.frequency);
				if (from) {
					wave.detune.setValueAtTime(100 * (from - key), at);
					wave.detune.setTargetAtTime(0, at + BEND, BEND);
				} else if (slide) {
					wave.detune.setValueAtTime(slide, at);
					wave.detune.setTargetAtTime(0, at, 0.012);
				}
				wave.connect(sum);
				wave.start(at);
				wave.stop(end);
			});
		}
	}

	/** breathe blows air around a note. */
	private breathe(frequency: number, much: number, at: number, end: number, to: AudioNode): void {
		const air = new AudioBufferSourceNode(this.audio, { buffer: this.shelf.noise, loop: true });
		air.connect(new BiquadFilterNode(this.audio, { type: "bandpass", frequency: frequency * 2, Q: 1.2 })).connect(new GainNode(this.audio, { gain: much })).connect(to);
		air.start(at, Math.random());
		air.stop(end);
	}

	/** amp gives where to plug in what an amplifier is to distort. The hum that comes of it, below the lowest key, is cut. */
	private amp(drive: number, lowest: number, to: AudioNode): AudioNode {
		const into = new GainNode(this.audio, { gain: 1 / 3 });
		into.connect(new WaveShaperNode(this.audio, { curve: this.shelf.amp(drive), oversample: "2x" })).connect(new BiquadFilterNode(this.audio, { type: "highpass", frequency: lowest })).connect(to);
		return into;
	}

	/** throat gives where to plug in what is to sound like a vowel. */
	private throat(vowel: [number, number][], to: AudioNode): AudioNode {
		const into = new GainNode(this.audio);
		for (const [frequency, gain] of vowel) into.connect(new BiquadFilterNode(this.audio, { type: "bandpass", frequency, Q: 5 })).connect(new GainNode(this.audio, { gain })).connect(to);
		return into;
	}

	private pluck(key: number, { pluck = 1, pick, shiver }: Voice, at: number, end: number, to: AudioNode, from?: number, take?: number): void {
		const { buffer, frequency } = this.shelf.string(key, pluck, pick, take);
		const rate = hertz(key) / frequency;
		const string = new AudioBufferSourceNode(this.audio, { buffer, playbackRate: rate });
		if (from) {
			string.playbackRate.setValueAtTime(hertz(from) / frequency, at);
			string.playbackRate.setTargetAtTime(rate, at + BEND, BEND);
		}
		if (shiver && end - at > 0.45) this.shiver(shiver * rate * CENT, at, end).connect(string.playbackRate);
		string.connect(to);
		string.start(at);
		string.stop(end);
	}

	/** bend gives a wave that bends another, less and less. */
	private bend(frequency: number, [times, much, fall]: [number, number, number], at: number, end: number): AudioNode {
		const wave = new OscillatorNode(this.audio, { frequency: frequency * times });
		const gain = new GainNode(this.audio, { gain: 0 });
		gain.gain.setValueAtTime(frequency * times * much, at);
		gain.gain.setTargetAtTime(0, at, fall / 2);
		wave.connect(gain);
		wave.start(at);
		wave.stop(end);
		return gain;
	}

	/** shiver gives what lets a long note waver by so much, but not at its start. */
	private shiver(most: number, at: number, end: number): AudioNode {
		const slow = new OscillatorNode(this.audio, { frequency: 5.2 + this.stray(0.5) });
		const much = new GainNode(this.audio, { gain: 0 });
		much.gain.setValueAtTime(0, at + 0.2);
		much.gain.linearRampToValueAtTime(most, at + 0.55);
		slow.connect(much);
		slow.start(at);
		slow.stop(end);
		return much;
	}

	stop(): void {
		const now = this.audio.currentTime;
		this.out.gain.setTargetAtTime(0, now, FADE / 4);
		setTimeout(() => this.out.disconnect(), FADE * 1500);
	}
}

/** stepOf gives how many seconds a step takes, and lateOf how late one starts because of the swing. */
export const stepOf = ({ tempo, style }: Tune) => 60 / tempo / style.beat;
export const lateOf = ({ style }: Tune, n: number) => (n % 2 ? style.swing : 0);

/** queues have the styles of each mood that are still to come. All are heard before any comes again. */
const queues = new Map<Mood, Style[]>();
let last: Style | undefined;

function nextStyle(mood: Mood): Style {
	let queue = queues.get(mood);
	if (!queue?.length) queues.set(mood, (queue = shuffled(STYLES.filter(({ moods }) => moods.includes(mood)), Math.random)));
	// What was just heard on another screen can wait.
	if (queue[0] === last && queue.length > 1) queue.push(queue.shift()!);
	return (last = queue.shift()!);
}

/** Player plays one tune after another in a mood, until it is stopped. */
class Player {
	readonly mood: Mood;
	private audio: AudioContext;
	private to: AudioNode;
	private tune!: Tune;
	private band?: Band;
	private at = 0;
	private next: number;
	private timer: ReturnType<typeof setInterval>;

	constructor(audio: AudioContext, to: AudioNode, mood: Mood, wait: number) {
		this.audio = audio;
		this.to = to;
		this.mood = mood;
		this.next = audio.currentTime + wait;
		this.start();
		this.timer = setInterval(() => this.fill(), OFTEN);
	}

	private start(): void {
		this.tune = compose(nextStyle(this.mood), Math.random);
		this.at = 0;
		const old = this.band;
		if (old) setTimeout(() => old.stop(), 1500);
		this.band = new Band(this.audio, this.to, this.tune);
	}

	private fill(): void {
		const { currentTime } = this.audio;
		// After a long pause it goes on from here, and does not catch up.
		if (this.next < currentTime) this.next = currentTime + 0.05;
		while (this.next < currentTime + AHEAD) {
			const step = stepOf(this.tune) / (isHurried ? HURRY : 1);
			const at = this.next + lateOf(this.tune, this.at) * step;
			for (const note of this.tune.steps[this.at]) this.band!.play(note, at, step);
			this.next += step;
			if (++this.at === this.tune.steps.length) this.start();
		}
	}

	stop(): void {
		clearInterval(this.timer);
		this.band?.stop();
	}
}

let isHurried = false;
/** hurry sets if the time is running out. */
export const hurry = (is: boolean) => void (isHurried = is);

let player: Player | undefined;

/** play changes what is played, unless it is that already. Without a mood it is silent. */
export function play(audio: AudioContext, to: AudioNode, mood?: Mood, wait = 0.1): void {
	if (player?.mood === mood) return;
	player?.stop();
	player = mood && new Player(audio, to, mood, wait);
}
