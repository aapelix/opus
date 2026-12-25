import type { User } from "./account.ts";
import type { Env } from "./env.ts";

// The daily AI allowance, shared by every AI tool (see sana/web/ts/ai.ts) and counted in
// neurons, what Workers AI bills by. A signed-in user has FREE or PLUS
// neurons a day; the account page and the terms say PLUS is three times FREE.
// Used up every day, PLUS costs about 1.20 € a month with VAT, which is about
// what Stripe leaves of the price. Everyone signed out shares a pool of ANYONE
// neurons, and all free users together are held to FREE_ALL neurons so that
// sign-ups cannot run up the bill. A Plus user has no shared cap.
export const ANYONE = 9500;
export const FREE_ALL = 40_000;
export const FREE = 1000;
export const PLUS = 3000;

// LIVE are the subscription states that keep Plus on, until the paid period
// and GRACE after it are over.
export const LIVE = ["active", "trialing", "past_due"];
export const GRACE = 3 * 86_400_000;

// The lists a user keeps of words, as sana/web/ts/mine.ts keeps them
// in the browser: how many words each keeps, and how long a removal is
// remembered.
export type Kind = "saved" | "history";
export const KINDS: Kind[] = ["saved", "history"];
export const MOST = { saved: 5000, history: 200 };
export const FORGET = 180 * 86_400_000;

export function allowance(me: User) {
	return me.paid ? PLUS : FREE;
}

export function budget(env: Env, name: string) {
	return env.BUDGET.get(env.BUDGET.idFromName(name), { locationHint: "eeur" });
}

// uses is a user's own daily AI allowance.
export function uses(env: Env, me: User) {
	return budget(env, `ai:${me.id}`);
}

// share is how much of limit used is, in whole percent up to 100. Any use at
// all shows as at least 1.
export function share(used: number, limit: number) {
	return Math.min(100, Math.ceil((used / limit) * 100));
}

export function accounts(env: Env) {
	return env.ACCOUNTS.get(env.ACCOUNTS.idFromName("main"), { locationHint: "eeur" });
}
