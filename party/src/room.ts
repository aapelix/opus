/** A room: who is in it, what they play, and when something happens next. It knows nothing of where it runs. */

import { DrawGame } from "./draw.ts";
import { FakeGame } from "./fake.ts";
import type { Game } from "./game.ts";
import { PhoneGame } from "./phone.ts";
import { LEAST, LOOKS, NAME_MAX, PLAYERS_MAX, STICKERS, type Asked, type Ball, type Look, type Mode, type Options, type Player, type Stage, type Told, type View } from "./protocol.ts";
import { apply, hasRoom, isOp, type Stroke } from "./sheet.ts";
import type { Random } from "./ideas.ts";

const GAMES = { draw: DrawGame, phone: PhoneGame, fake: FakeGame };

/** isMode tells if there is a game of this name. A room saved long ago may be of one that is no more. */
export const isMode = (mode: string): mode is Mode => Object.hasOwn(GAMES, mode);

const SECOND = 1000;
/** A host who is away this long loses the room to another, and in the lobby anyone away for longer is forgotten. */
const HOST_AWAY = 30 * SECOND;
const AWAY = 120 * SECOND;
/** EMPTY is how long a room stays when no one is in it. */
const EMPTY = 600 * SECOND;
/** BARRED_MAX is how many of the kicked ones a room remembers. */
const BARRED_MAX = 50;

export interface Member extends Player {
	key: string;
	/** goneAt is when they left, if they are not here. */
	goneAt?: number;
}

/** Kept is what is saved of a room, but for the drawings. */
export interface Kept {
	members: Member[];
	host: number;
	/** last is the newest number given to a member or a drawing. */
	last: number;
	stage: Stage;
	mode: Mode;
	options: Options;
	state?: unknown;
	/** due is when the game goes on, and ends when the step does. */
	due?: number;
	ends?: number;
	total: number;
	/** emptyAt is when the last one left. */
	emptyAt?: number;
	/** barred has the keys of those who were kicked out. */
	barred?: string[];
}

/** Wires are what a room needs from outside. */
export interface Wires {
	now(): number;
	random: Random;
	key(): string;
	send(id: number, told: Told): void;
	/** drop ends the connection of a member. */
	drop(id: number, why: "kicked" | "moved"): void;
}

const isIn = (n: unknown, most: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < most;

/** tidy makes a text of what a browser sent, with at most so many letters. */
export function tidy(text: unknown, most: number): string {
	if (typeof text !== "string") return "";
	const clean = text.slice(0, 4 * most).normalize("NFC").replace(/[\p{C}\p{Z}\s]+/gu, " ").trim();
	return [...clean].slice(0, most).join("").trim();
}

function lookOf(look: unknown): Look {
	const { fur, hat, face, thing } = (look ?? {}) as Partial<Look>;
	const [a, b, c, d] = [fur, hat, face, thing].map((n) => (isIn(n, LOOKS) ? n : 0));
	return { fur: a, hat: b, face: c, thing: d };
}

/** ballOf gives the ball that a browser sent, if it can be one. */
function ballOf(ball: unknown): Ball | undefined {
	const { x, y, vx, vy, n } = (ball ?? {}) as Ball;
	const isFine = [x, y, vx, vy].every((v) => Number.isFinite(v) && Math.abs(v) < 5000) && isIn(n, 10_000);
	return isFine ? { x, y, vx, vy, n } : undefined;
}

export class Room {
	readonly kept: Kept;
	readonly sheets: Map<string, Stroke[]>;
	/** touched are the drawings to save. */
	readonly touched = new Set<string>();
	readonly wires: Wires;
	private game?: Game;
	private isShown = true;
	private isSaved = true;

	constructor(wires: Wires, kept?: Kept, sheets = new Map<string, Stroke[]>()) {
		this.wires = wires;
		this.sheets = sheets;
		this.kept = kept ?? { members: [], host: 0, last: 0, stage: "lobby", mode: "draw", options: { rounds: 1, pace: 1 }, total: 0 };
		if (this.kept.state) this.game = new GAMES[this.kept.mode](this, this.kept.state as never);
	}

	get now(): number {
		return this.wires.now();
	}

	/** here gives the members who are connected. */
	get here(): Member[] {
		return this.kept.members.filter((m) => m.isHere);
	}

	/** left is how many milliseconds the step still has. */
	get left(): number {
		return Math.max(0, (this.kept.ends ?? 0) - this.now);
	}

	member(id: number): Member | undefined {
		return this.kept.members.find((m) => m.id === id);
	}

	isHere(id: number): boolean {
		return !!this.member(id)?.isHere;
	}

	/** show sends everyone the view when the event at hand is over. */
	show(): void {
		this.isShown = false;
		this.isSaved = false;
	}

	/** wait gives the step so many milliseconds. */
	wait(ms: number): void {
		Object.assign(this.kept, { total: ms, ends: this.now + ms, due: this.now + ms });
	}

	/** wake lets the game go on earlier than when the step ends. */
	wake(at: number): void {
		this.kept.due = Math.min(at, this.kept.ends ?? at);
	}

	rest(): void {
		Object.assign(this.kept, { total: 0, ends: undefined, due: undefined });
	}

	all(told: Told, ids = this.here.map((m) => m.id)): void {
		for (const id of ids) if (this.isHere(id)) this.wires.send(id, told);
	}

	newSheet(): string {
		const id = String(++this.kept.last);
		this.sheets.set(id, []);
		this.touched.add(id);
		return id;
	}

	/** end shows who won. */
	end(): void {
		this.kept.stage = "end";
		this.rest();
		this.show();
	}

	/** isBarred is true for the key of someone who was kicked out. */
	isBarred(key?: string): boolean {
		return !!key && !!this.kept.barred?.includes(key);
	}

	/** join gives the member that a browser is: the one it was, if it knows the key, or a new one. connect ties it to its number. */
	join({ name, look, key, isSure }: Extract<Asked, { t: "hello" }>, connect: (id: number) => void = () => {}): Member | undefined {
		const { members } = this.kept;
		let m = key ? members.find((m) => m.key === key) : undefined;
		// Another tab of the same browser is another player.
		if (m?.isHere && !isSure) m = undefined;
		if (m) {
			if (m.isHere) this.wires.drop(m.id, "moved");
		} else {
			if (members.length >= PLAYERS_MAX) this.forget((x) => x.isHere);
			if (members.length >= PLAYERS_MAX) return;
			m = { id: ++this.kept.last, key: this.wires.key(), name: "", look: lookOf(look), isHere: true, score: 0, x: this.space() };
			members.push(m);
		}
		connect(m.id);
		m.isHere = true;
		m.goneAt = undefined;
		this.kept.emptyAt = undefined;
		this.dress(m, name, look);
		if (!this.isHere(this.kept.host)) {
			const host = this.member(this.kept.host);
			if (!host || this.isAway(host, HOST_AWAY)) this.kept.host = m.id;
		}
		this.wires.send(m.id, { t: "welcome", you: m.id, key: m.key });
		this.game?.changed();
		this.show();
		return m;
	}

	/** space gives a place in the lobby away from the others. */
	private space(): number {
		const { members } = this.kept;
		const free = (x: number) => Math.min(1, ...members.map((m) => Math.abs(m.x - x)));
		const some = Array.from({ length: 12 }, () => 0.08 + 0.84 * this.wires.random());
		return some.reduce((a, b) => (free(b) > free(a) ? b : a));
	}

	leave(id: number): void {
		const m = this.member(id);
		if (!m?.isHere) return;
		m.isHere = false;
		m.goneAt = this.now;
		if (!this.here.length) this.kept.emptyAt = this.now;
		this.game?.changed();
		this.show();
	}

	private isAway(m: Member, ms: number): boolean {
		return m.goneAt !== undefined && this.now >= m.goneAt + ms;
	}

	private forget(stays: (m: Member) => boolean): void {
		const { members } = this.kept;
		members.splice(0, members.length, ...members.filter(stays));
	}

	private dress(m: Member, name: unknown, look: unknown): void {
		const own = tidy(name, NAME_MAX) || "Saukko";
		const taken = new Set(this.kept.members.filter((x) => x !== m).map((x) => x.name.toLowerCase()));
		m.name = own;
		for (let n = 2; taken.has(m.name.toLowerCase()); n++) m.name = `${[...own].slice(0, NAME_MAX - 3).join("")} ${n}`;
		m.look = lookOf(look);
	}

	/** hear does what a member asks. What makes no sense is left undone. */
	hear(id: number, asked: Asked): void {
		const m = this.member(id);
		if (!m?.isHere) return;
		const { kept } = this;
		const isHost = kept.host === id;
		const isPlaying = kept.stage === "game";
		switch (asked.t) {
			case "me":
				if (isPlaying) return;
				this.dress(m, asked.name, asked.look);
				return this.show();
			case "walk":
				if (typeof asked.x !== "number" || !(asked.x >= 0 && asked.x <= 1)) return;
				m.x = asked.x;
				return this.all({ t: "walk", id, x: m.x });
			case "ball": {
				const ball = ballOf(asked.ball);
				if (ball && kept.stage === "lobby") this.all({ t: "ball", ball }, this.here.map((m) => m.id).filter((to) => to !== id));
				return;
			}
			case "stick":
				if (isIn(asked.n, STICKERS)) this.all({ t: "stick", id, n: asked.n });
				return;
			case "set": {
				const { rounds, pace } = asked.options ?? {};
				if (!isHost || isPlaying || !isMode(asked.mode) || !isIn(rounds, 3) || !isIn(pace, 3)) return;
				Object.assign(kept, { mode: asked.mode, options: { rounds, pace } });
				return this.show();
			}
			case "start":
				if (isHost && !isPlaying && this.here.length >= LEAST[kept.mode]) this.start();
				return;
			case "stop":
				if (isHost && kept.stage !== "lobby") this.stop();
				return;
			case "kick":
				if (isHost && asked.id !== id) this.kick(asked.id);
				return;
			case "sheet": {
				const strokes = this.sheets.get(asked.id);
				if (strokes && this.game?.sees(id, asked.id)) this.wires.send(id, { t: "sheet", id: asked.id, strokes });
				return;
			}
			case "op":
				if (isPlaying) this.draw(id, asked);
				return;
			default:
				if (isPlaying) this.game?.hear(m, asked);
		}
	}

	private draw(id: number, { id: sheet, op }: Extract<Asked, { t: "op" }>): void {
		const strokes = this.sheets.get(sheet);
		if (!strokes || !isOp(op)) return;
		if ((op[0] === "line" || op[0] === "to" || op[0] === "fill") && !hasRoom(strokes)) return;
		if (!this.game?.draws(id, sheet, op)) return;
		if (!apply(strokes, op)) return;
		// A line grows many times a second: it is saved when the pen is up.
		if (op[0] !== "to") this.touched.add(sheet);
		this.all({ t: "op", id: sheet, op }, this.here.map((m) => m.id).filter((to) => to !== id && this.game?.sees(to, sheet)));
		this.game.drew(op);
	}

	private start(): void {
		const { kept } = this;
		this.forget((m) => m.isHere);
		for (const m of kept.members) m.score = 0;
		this.sheets.clear();
		kept.stage = "game";
		this.game = new GAMES[kept.mode](this);
		this.game.start();
		this.show();
	}

	private stop(): void {
		this.kept.stage = "lobby";
		this.kept.state = this.game = undefined;
		this.sheets.clear();
		this.rest();
		this.show();
	}

	private kick(id: number): void {
		const m = this.member(id);
		if (!m) return;
		this.kept.barred = [...(this.kept.barred ?? []), m.key].slice(-BARRED_MAX);
		this.wires.drop(id, "kicked");
		this.leave(id);
		this.forget((m) => m.id !== id);
		this.show();
	}

	/** next is when tick must be called, if ever. */
	next(): number | undefined {
		const { kept } = this;
		const times = [kept.due, kept.emptyAt && kept.emptyAt + EMPTY];
		for (const m of kept.members) {
			if (m.goneAt === undefined) continue;
			if (m.id === kept.host && this.here.length) times.push(m.goneAt + HOST_AWAY);
			else if (kept.stage === "lobby") times.push(m.goneAt + AWAY);
		}
		const all = times.filter((t) => t !== undefined);
		return all.length ? Math.min(...all) : undefined;
	}

	/** isOver is true when the room may be forgotten. */
	get isOver(): boolean {
		return this.kept.emptyAt !== undefined && this.now >= this.kept.emptyAt + EMPTY;
	}

	/** tick does what is due. */
	tick(): void {
		const { kept } = this;
		const host = this.member(kept.host);
		const [heir] = this.here;
		if (heir && (!host || this.isAway(host, HOST_AWAY))) {
			kept.host = heir.id;
			this.show();
		}
		if (kept.stage === "lobby" && kept.members.some((m) => this.isAway(m, AWAY))) {
			this.forget((m) => !this.isAway(m, AWAY));
			this.show();
		}
		if (kept.due !== undefined && this.now >= kept.due) {
			kept.due = undefined;
			this.game?.due();
			this.show();
		}
	}

	private view(m: Member): View {
		const { host, stage, mode, options, members, total } = this.kept;
		const players = members.map(({ id, name, look, isHere, score, x }): Player => ({ id, name, look, isHere, score, x }));
		return { host, stage, mode, options, players, game: this.game?.view(m), left: this.left, total };
	}

	/** settle ends an event: it sends what changed, and tells if the room is to be saved. */
	settle(): boolean {
		if (!this.isShown) for (const m of this.here) this.wires.send(m.id, { t: "view", view: this.view(m) });
		const isChanged = !this.isSaved;
		this.isShown = this.isSaved = true;
		this.kept.state = this.game?.s;
		return isChanged;
	}
}
