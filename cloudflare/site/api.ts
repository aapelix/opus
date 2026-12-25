/** What the site answers in JSON. The scripts of its pages read it by the same types. */

import type { Sent } from "../../sana/src/game/game.ts";

export interface Failure {
	error: string;
}

/** Allowance tells how much of the day's AI a user has used, in percent. */
export interface Allowance {
	used?: number;
	plus?: boolean;
	error?: string;
	/** out is whose allowance is used up. */
	out?: string;
}

/** Said is a translation, and on Plus what the writer means. */
export interface Said {
	text: string;
	meaning?: string;
}

/** Kind is one of the lists a user keeps of words. */
export type Kind = "saved" | "history";

/** Mark tells when a word was put on a list, and 1 if it was taken off. */
export type Mark = [at: number, gone: 0 | 1];
export type Marks = Record<Kind, Record<string, Mark>>;

/** Lists are a user's words that a browser has not seen. */
export interface Lists extends Marks {
	who: string;
	cleared: Record<Kind, number>;
	seq: number;
}

/** Today is the day's game. A user who has signed out has no moves. */
export interface Today {
	day: number;
	game: Sent;
	moves: string[] | null;
	who?: string;
}

export interface Moves {
	moves: string[];
}

/** Streak has the days a user has played. */
export interface Streak {
	who: string;
	days: number[];
}

export function reply<T extends object = Failure>(body: T, status = 200): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

/** fields reads the body of a request, in which nothing is sure to be there. */
export const fields = (body: unknown): Record<string, unknown> => (body && typeof body === "object" && !Array.isArray(body) ? { ...body } : {});
