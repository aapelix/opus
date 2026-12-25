/** What a day's game holds. */

/** FIRST is 22 December 2026, the day of the first game, in days since 1970. */
export const FIRST = 20_809;

/** Game is what the page needs for one day. */
export interface Game {
	/** way is how it is played: "rounds", "guess" or "hive". */
	way: string;
	title: string;
	help: string;
	rounds: Round[];
	/** word is what to guess, or the letters of a hive, the middle one first. */
	word: string;
	/** words are those of a hive that most know, and rare the others. */
	words: string[];
	rare: string[];
}

/** Round asks for one thing: to pick one of the options, to put the tiles in order, or else to write. */
export interface Round {
	ask: string;
	note: string;
	options: string[];
	tiles: string[];
	/** answers are all right, and the first is the one to show. */
	answers: string[];
	/** source and url tell where a text is from, once the round is over. */
	source: string;
	url: string;
	/** lemma is a word to look up once the round is over. */
	lemma: string;
}

/** Sent is a game as the page gets it: without what is empty. What its way of playing needs is there. */
export type Sent = Omit<Game, "rare" | "rounds"> & { rare?: string[]; rounds: SentRound[] };
export type SentRound = Pick<Round, "ask" | "answers"> & Partial<Round>;
