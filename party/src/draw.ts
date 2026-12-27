/** Piirrä ja arvaa: one draws a word and the others guess it. */

import { Game } from "./game.ts";
import { pick, shuffled } from "./ideas.ts";
import { TEXT_MAX, type Asked, type DrawView, type Level } from "./protocol.ts";
import { tidy, type Member, type Room } from "./room.ts";
import { DRAWN, isNear, plain } from "./words.ts";

const ROUNDS = [1, 2, 3];
const TIMES = [100_000, 75_000, 50_000];
const CHOOSE = 12_000;
const SHOW = 6_500;
/** LOST is how long an artist who left may take to come back. */
const LOST = 8_000;
/** WORTH is how much more a harder word gives. */
const WORTH = [1, 1.5, 2];
/** HINTS are the parts of the time after which a letter is given. */
const HINTS = [0.45, 0.65, 0.82];

interface State {
	round: number;
	turn: number;
	order: number[];
	step: DrawView["step"];
	words: [string, Level][];
	used: string[];
	word: string;
	level: Level;
	sheet: string;
	solved: number[];
	gains: Record<number, number>;
	/** given are the places of the letters that all may see. */
	given: number[];
	lostAt?: number;
}

const tens = (n: number) => Math.round(n / 10) * 10;

export class DrawGame extends Game<State> {
	constructor(room: Room, s?: State) {
		super(room, s ?? { round: 0, turn: -1, order: [], step: "choose", words: [], used: [], word: "", level: 0, sheet: "", solved: [], gains: {}, given: [] });
	}

	private get artist(): number {
		return this.s.order[this.s.turn];
	}

	start(): void {
		this.s.order = shuffled(this.room.here.map((m) => m.id), this.room.wires.random);
		this.turn();
	}

	/** turn goes on to the next artist who is here. */
	private turn(): void {
		const { s, room } = this;
		if (room.here.length < 2) return room.end();
		do {
			if (++s.turn < s.order.length) continue;
			s.turn = 0;
			if (++s.round >= ROUNDS[room.kept.options.rounds]) {
				s.round--;
				return room.end();
			}
		} while (!room.isHere(this.artist));
		s.words = DRAWN.map((all, i) => [pick(all.filter((w) => !s.used.includes(w)), room.wires.random), i as Level]);
		s.used.push(...s.words.map(([w]) => w));
		if (s.sheet) room.sheets.delete(s.sheet);
		Object.assign(s, { step: "choose", word: "", sheet: "", solved: [], gains: {}, given: [], lostAt: undefined });
		room.wait(CHOOSE);
		room.show();
	}

	private choose(n: number): void {
		const { s, room } = this;
		[s.word, s.level] = s.words[n];
		s.step = "draw";
		s.sheet = room.newSheet();
		room.wait(TIMES[room.kept.options.pace]);
		this.plan();
		room.show();
	}

	/** letters are the places in the word that are hidden at first. */
	private get letters(): number[] {
		return [...this.s.word].flatMap((c, i) => (/[\p{L}\p{N}]/u.test(c) ? [i] : []));
	}

	/** plan wakes the room for the next hint or the end. */
	private plan(): void {
		const { s, room } = this;
		const { ends = 0, total } = room.kept;
		const most = Math.min(HINTS.length, Math.floor(this.letters.length / 3));
		let at = s.given.length < most ? ends - total + total * HINTS[s.given.length] : ends;
		if (s.lostAt !== undefined) at = Math.min(at, s.lostAt + LOST);
		room.wake(at);
	}

	due(): void {
		const { s, room } = this;
		if (s.step === "show") return this.turn();
		const isLost = s.lostAt !== undefined && room.now >= s.lostAt + LOST;
		if (s.step === "choose") {
			if (isLost) return this.turn();
			// The artist came back.
			return room.left > 0 ? room.wake(room.now + room.left) : this.choose(0);
		}
		if (isLost || room.left <= 0) return this.finish();
		s.given.push(pick(this.letters.filter((i) => !s.given.includes(i)), room.wires.random));
		this.plan();
	}

	changed(): void {
		const { s, room } = this;
		if (room.kept.stage !== "game" || s.step === "show") return;
		if (room.isHere(this.artist)) s.lostAt = undefined;
		else s.lostAt ??= room.now;
		if (s.step === "draw") {
			this.plan();
			this.check();
		} else if (s.lostAt !== undefined) {
			room.wake(s.lostAt + LOST);
		}
		for (const { id } of room.here) if (!s.order.includes(id)) s.order.push(id);
	}

	/** check ends the turn when everyone has guessed. */
	private check(): void {
		const others = this.room.here.filter((m) => m.id !== this.artist);
		if (others.length && others.every((m) => this.s.solved.includes(m.id))) this.finish();
	}

	private finish(): void {
		const { s, room } = this;
		const others = Math.max(1, room.here.filter((m) => m.id !== this.artist).length, s.solved.length);
		const sum = s.solved.reduce((n, id) => n + s.gains[id], 0);
		if (sum) s.gains[this.artist] = tens(sum / others);
		for (const m of room.kept.members) m.score += s.gains[m.id] ?? 0;
		s.step = "show";
		room.wait(SHOW);
		room.show();
	}

	private knows(id: number): boolean {
		return this.s.step === "show" || id === this.artist || this.s.solved.includes(id);
	}

	hear(m: Member, asked: Asked): void {
		const { s } = this;
		if (asked.t === "choose") {
			if (m.id === this.artist && s.step === "choose" && [0, 1, 2].includes(asked.n)) this.choose(asked.n);
		} else if (asked.t === "say") {
			const text = tidy(asked.text, TEXT_MAX);
			if (text) this.say(m, text);
		}
	}

	private say(m: Member, text: string): void {
		const { s, room } = this;
		if (s.step !== "draw") {
			if (s.step === "show" || m.id !== this.artist) room.all({ t: "said", id: m.id, text, tone: "chat" });
			return;
		}
		if (this.knows(m.id)) {
			const knowing = room.here.map((x) => x.id).filter((id) => this.knows(id));
			return room.all({ t: "said", id: m.id, text, tone: "chat" }, knowing);
		}
		if (plain(text) !== plain(s.word)) {
			room.all({ t: "said", id: m.id, text, tone: "chat" });
			if (isNear(text, s.word)) room.wires.send(m.id, { t: "said", text: `${text} on lähellä!`, tone: "near" });
			return;
		}
		s.gains[m.id] = tens((100 + (200 * room.left) / room.kept.total) * WORTH[s.level]);
		s.solved.push(m.id);
		room.all({ t: "said", id: m.id, text: "arvasi oikein!", tone: "good" });
		room.show();
		this.check();
	}

	draws(id: number, sheet: string): boolean {
		return this.s.step === "draw" && id === this.artist && sheet === this.s.sheet;
	}

	sees(_id: number, sheet: string): boolean {
		return sheet === this.s.sheet;
	}

	view(m: Member): DrawView {
		const { s, room } = this;
		const { round, step, level, sheet, solved } = s;
		const knows = this.knows(m.id);
		const hidden = [...s.word].map((c, i) => (s.given.includes(i) || !this.letters.includes(i) ? c : "_")).join("");
		return {
			mode: "draw", round, rounds: ROUNDS[room.kept.options.rounds], step, artist: this.artist, level, sheet, solved, knows,
			words: step === "choose" && m.id === this.artist ? s.words : undefined,
			word: knows ? s.word : hidden,
			gains: step === "show" ? s.gains : {},
		};
	}
}
