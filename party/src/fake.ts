/** Valesaukko: all draw the same picture, a line each in turn. One of them does not know what it is of, and the others try to find out who. */

import { Game } from "./game.ts";
import { pick, shuffled } from "./ideas.ts";
import { TEXT_MAX, type Asked, type FakeView } from "./protocol.ts";
import { tidy, type Member, type Room } from "./room.ts";
import { LINE_MAX, LINE_SIZE, lengthOf, type Op } from "./sheet.ts";
import { TOPICS } from "./words.ts";

const ROUNDS = [2, 3, 5];
const DEAL = 7_000;
const TURNS = [20_000, 13_000, 8_000];
const VOTES = [50_000, 35_000, 20_000];
/** REVEAL has time for the votes to come up before the fake one does. */
const REVEAL = 7_000;
const GUESS = 20_000;
const SHOW = 9_000;
const OPTIONS = 8;
const LEAST = 3;
/** PENS are the inks of the players, the ones that differ the most first. */
const PENS = [4, 12, 10, 6, 13, 14, 7, 11, 1, 9, 8, 2];

/** RIGHT is for a right vote, CAUGHT for all when the fake one is lost, STOLEN and ESCAPED for the fake one. */
const POINTS = { RIGHT: 100, CAUGHT: 100, STOLEN: 200, ESCAPED: 300 };

interface State {
	round: number;
	step: FakeView["step"];
	topic: string;
	word: string;
	used: string[];
	fake: number;
	order: number[];
	/** turn counts the lines, and all is how many there will be. */
	turn: number;
	all: number;
	sheet: string;
	/** isDown is true when the line of this turn has begun, and last is where it is. */
	isDown: boolean;
	last: number[];
	drawn: number;
	votes: Record<number, number>;
	options: string[];
	guess: string;
	gains: Record<number, number>;
}

/** lapsOf tells how many lines each draws. The more there are, the fewer it takes. */
const lapsOf = (n: number) => (n < 5 ? 3 : n < 10 ? 2 : 1);

export class FakeGame extends Game<State> {
	constructor(room: Room, s?: State) {
		super(room, s ?? { round: -1, step: "deal", topic: "", word: "", used: [], fake: 0, order: [], turn: 0, all: 0, sheet: "", isDown: false, last: [], drawn: 0, votes: {}, options: [], guess: "", gains: {} });
	}

	start(): void {
		this.deal();
	}

	private go(step: State["step"], ms: number): void {
		this.s.step = step;
		this.room.wait(ms);
		this.room.show();
	}

	private deal(): void {
		const { s, room } = this;
		const { random } = room.wires;
		if (room.here.length < LEAST || s.round + 1 >= ROUNDS[room.kept.options.rounds]) return room.end();
		if (s.sheet) room.sheets.delete(s.sheet);
		// A topic with words left comes with the word, so that each word is as likely.
		const [topic, word] = pick(TOPICS.flatMap(([topic, words]) => words.map((w) => [topic, w])).filter(([, w]) => !s.used.includes(w)), random);
		const order = shuffled(room.here.map((m) => m.id), random);
		s.used.push(word);
		Object.assign(s, { round: s.round + 1, topic, word, order, fake: pick(order, random), turn: -1, all: order.length * lapsOf(order.length), sheet: room.newSheet(), votes: {}, options: [], guess: "", gains: {} });
		this.go("deal", DEAL);
	}

	private get artist(): number {
		return this.s.order[this.s.turn % this.s.order.length];
	}

	/** next gives the pen to the next one who is here. */
	private next(): void {
		const { s, room } = this;
		Object.assign(s, { isDown: false, last: [], drawn: 0 });
		do s.turn++;
		while (s.turn < s.all && !room.isHere(this.artist));
		if (s.turn < s.all) this.go("draw", TURNS[room.kept.options.pace]);
		else this.go("vote", VOTES[room.kept.options.pace]);
	}

	/** suspect gives the one with the most votes, if there is only one. */
	private get suspect(): number | undefined {
		const counts = this.s.order.map((id) => Object.values(this.s.votes).filter((v) => v === id).length);
		const most = Math.max(...counts);
		return most && counts.indexOf(most) === counts.lastIndexOf(most) ? this.s.order[counts.indexOf(most)] : undefined;
	}

	due(): void {
		const { s, room } = this;
		if (s.step === "deal" || s.step === "draw") return this.next();
		if (s.step === "vote") return this.go("reveal", REVEAL);
		if (s.step === "show") return this.deal();
		if (s.step === "reveal" && this.suspect === s.fake) {
			const [, words] = TOPICS.find(([topic]) => topic === s.topic)!;
			const others = shuffled(words.filter((w) => w !== s.word), room.wires.random).slice(0, OPTIONS - 1);
			s.options = shuffled([s.word, ...others], room.wires.random);
			return this.go("guess", GUESS);
		}
		this.count();
	}

	private count(): void {
		const { s, room } = this;
		const add = (id: number, n: number) => (s.gains[id] = (s.gains[id] ?? 0) + n);
		const isCaught = this.suspect === s.fake;
		for (const [id, vote] of Object.entries(s.votes)) if (vote === s.fake) add(Number(id), POINTS.RIGHT);
		if (!isCaught) add(s.fake, POINTS.ESCAPED);
		else if (s.guess === s.word) add(s.fake, POINTS.STOLEN);
		else for (const id of s.order) if (id !== s.fake) add(id, POINTS.CAUGHT);
		for (const m of room.kept.members) m.score += s.gains[m.id] ?? 0;
		this.go("show", SHOW);
	}

	changed(): void {
		if (this.room.kept.stage === "game") this.check();
	}

	/** check ends the vote when all have voted. */
	private check(): void {
		const { s, room } = this;
		const voters = room.here.filter((m) => s.order.includes(m.id));
		if (s.step === "vote" && voters.length && voters.every((m) => s.votes[m.id])) this.due();
	}

	hear(m: Member, asked: Asked): void {
		const { s, room } = this;
		if (asked.t === "say") {
			const text = tidy(asked.text, TEXT_MAX);
			if (text) room.all({ t: "said", id: m.id, text, tone: "chat" });
		} else if (asked.t === "vote" && s.step === "vote" && asked.id !== m.id && s.order.includes(m.id) && s.order.includes(asked.id)) {
			s.votes[m.id] = asked.id;
			room.show();
			this.check();
		} else if (asked.t === "choose" && s.step === "guess" && m.id === s.fake && typeof s.options[asked.n] === "string") {
			s.guess = s.options[asked.n];
			this.count();
		}
	}

	/** draws lets the one in turn draw one line in their own ink, and no longer than all may. */
	draws(id: number, sheet: string, op: Op): boolean {
		const { s } = this;
		if (s.step !== "draw" || id !== this.artist || sheet !== s.sheet) return false;
		if (op[0] === "line") {
			if (s.isDown || op[1] !== this.ink(id) || op[2] !== LINE_SIZE) return false;
			Object.assign(s, { isDown: true, last: op.slice(3) });
			return true;
		}
		if (!s.isDown || (op[0] !== "to" && op[0] !== "end")) return false;
		if (op[0] === "to") {
			const at = [...s.last, ...(op.slice(1) as number[])];
			const drawn = s.drawn + lengthOf(at);
			// The browser rounds, so it may go over by a little.
			if (drawn > LINE_MAX * 1.05) return false;
			Object.assign(s, { drawn, last: at.slice(-2) });
		}
		return true;
	}

	drew(op: Op): void {
		if (op[0] === "end") this.next();
	}

	sees(_id: number, sheet: string): boolean {
		return sheet === this.s.sheet;
	}

	private ink(id: number): number {
		return PENS[this.s.order.indexOf(id) % PENS.length];
	}

	view(m: Member): FakeView {
		const { s, room } = this;
		const { round, step, topic, order, turn, all, sheet, votes, options, guess, gains } = s;
		const role = m.id === s.fake ? "fake" : order.includes(m.id) ? "true" : "watch";
		const isTold = step === "reveal" || step === "guess" || step === "show";
		return {
			mode: "fake", round, rounds: ROUNDS[room.kept.options.rounds], step, topic, role, order, all, sheet,
			turn: Math.max(0, turn),
			artist: step === "draw" ? this.artist : undefined,
			word: role === "true" || step === "show" ? s.word : undefined,
			inks: Object.fromEntries(order.map((id) => [id, this.ink(id)])),
			voted: Object.keys(votes).map(Number),
			vote: votes[m.id],
			...(isTold && { fake: s.fake, votes, isCaught: this.suspect === s.fake }),
			options: step === "guess" ? options : [],
			guess: step === "show" ? guess : "",
			gains: step === "show" ? gains : {},
		};
	}
}
