/** What a browser and a room say to each other. */

import type { Op, Stroke } from "./sheet.ts";

export type Mode = "draw" | "phone" | "fake";
export type Stage = "lobby" | "game" | "end";

/** Look is how an otter looks: the numbers of its fur, hat, face and what it holds, 0 being nothing. */
export interface Look {
	fur: number;
	hat: number;
	face: number;
	thing: number;
}

/** LOOKS is how many there are of each part of a look. */
export const LOOKS = 12;
export const STICKERS = 6;
export const NAME_MAX = 14;
export const TEXT_MAX = 90;
export const PLAYERS_MAX = 12;
/** LEAST is how many it takes to play each. */
export const LEAST: Record<Mode, number> = { draw: 2, phone: 3, fake: 3 };

/** pagesOf gives how long the stories of Rikkinäinen puhelin may be, for so many players. The long ones end in words, as they began. */
export const pagesOf = (players: number) => [Math.min(players, 8), 11, 21];

/** Options are what the host may set: how many rounds, and how fast, from 0 to 2. */
export interface Options {
	rounds: number;
	pace: number;
}

export interface Player {
	id: number;
	name: string;
	look: Look;
	isHere: boolean;
	score: number;
	/** x is where they stand in the lobby, from 0 to 1. */
	x: number;
}

/** Ball is the one in the lobby. x and vx are by the width of the floor, y and vy in pixels, and n is how many hits it has stayed up. */
export interface Ball {
	x: number;
	y: number;
	vx: number;
	vy: number;
	n: number;
}

export type Level = 0 | 1 | 2;

export interface DrawView {
	mode: "draw";
	round: number;
	rounds: number;
	step: "choose" | "draw" | "show";
	artist: number;
	level: Level;
	/** words are what the artist may choose from. */
	words?: [string, Level][];
	/** word is whole for those who know it. The others see _ for each letter they don't. */
	word: string;
	knows: boolean;
	sheet: string;
	/** solved has who guessed it, in order, and gains what each got from the turn. */
	solved: number[];
	gains: Record<number, number>;
}

/** Page is one of a book: a text or a drawing. */
export interface Page {
	by: number;
	text?: string;
	sheet?: string;
	laughs: number[];
}

export interface PhoneView {
	mode: "phone";
	step: number;
	steps: number;
	/** task is what to do now, or album when the books are read. */
	task: "write" | "draw" | "tell" | "wait" | "album";
	/** from is what the one before made. */
	from?: Page;
	text?: string;
	sheet?: string;
	done: number[];
	book: number;
	books: number;
	owner?: number;
	pages: Page[];
}

export interface FakeView {
	mode: "fake";
	round: number;
	rounds: number;
	step: "deal" | "draw" | "vote" | "reveal" | "guess" | "show";
	/** role is true for those who know the word, and watch for those who came in the middle. */
	role: "true" | "fake" | "watch";
	topic: string;
	/** word is not told to the fake one before the end. */
	word?: string;
	sheet: string;
	order: number[];
	inks: Record<number, number>;
	/** turn is how many lines are drawn, of all. */
	turn: number;
	all: number;
	artist?: number;
	/** voted has who have voted, and vote whom this player did. Whom the others did is told when all have. */
	voted: number[];
	vote?: number;
	votes?: Record<number, number>;
	fake?: number;
	isCaught?: boolean;
	/** options are what a caught one may guess from. */
	options: string[];
	guess: string;
	gains: Record<number, number>;
}

export type GameView = DrawView | PhoneView | FakeView;

export interface View {
	host: number;
	stage: Stage;
	mode: Mode;
	options: Options;
	players: Player[];
	game?: GameView;
	/** left is how many milliseconds the step still has, of total. */
	left: number;
	total: number;
}

export type Tone = "chat" | "good" | "near" | "info";

/** Asked is what a browser sends. */
export type Asked =
	| { t: "hello"; name: string; look: Look; key?: string; isSure?: boolean }
	| { t: "me"; name: string; look: Look }
	| { t: "walk"; x: number }
	| { t: "ball"; ball: Ball }
	| { t: "stick"; n: number }
	| { t: "set"; mode: Mode; options: Options }
	| { t: "start" }
	| { t: "stop" }
	| { t: "kick"; id: number }
	| { t: "sheet"; id: string }
	| { t: "op"; id: string; op: Op }
	| { t: "choose"; n: number }
	| { t: "vote"; id: number }
	| { t: "say"; text: string }
	| { t: "text"; text: string }
	| { t: "done"; isDone: boolean }
	| { t: "laugh" }
	| { t: "next" };

/** Told is what a room sends. */
export type Told =
	| { t: "welcome"; you: number; key: string }
	| { t: "view"; view: View }
	| { t: "walk"; id: number; x: number }
	| { t: "ball"; ball: Ball }
	| { t: "stick"; id: number; n: number }
	| { t: "sheet"; id: string; strokes: Stroke[] }
	| { t: "op"; id: string; op: Op }
	| { t: "said"; id?: number; text: string; tone: Tone }
	| { t: "laugh"; id: number }
	| { t: "bye"; why: "full" | "kicked" | "moved" | "none" };
