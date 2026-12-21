// The daily AI allowance, shared by every AI tool (see ai.js). A signed-in
// user has FREE or PLUS uses a day (aiFree and aiPlus in view.go). Everyone
// signed out shares a pool of ANYONE neurons, and all free users together are
// held to FREE_ALL neurons so that sign-ups cannot run up the bill. A Plus user
// has no shared cap.
export const ANYONE = 9500;
export const FREE_ALL = 40_000;
export const FREE = 10;
export const PLUS = 40;

// LIVE are the subscription states that keep Plus on, until the paid period
// and GRACE after it are over.
export const LIVE = ["active", "trialing", "past_due"];
export const GRACE = 3 * 86_400_000;

// The lists a user keeps of words, as internal/web/assets/js/mine.js keeps them
// in the browser: how many words each keeps, and how long a removal is
// remembered.
export const KINDS = ["saved", "history"];
export const MOST = { saved: 5000, history: 200 };
export const FORGET = 180 * 86_400_000;

export function allowance(me) {
	return me.paid ? PLUS : FREE;
}

export function budget(env, name) {
	return env.BUDGET.get(env.BUDGET.idFromName(name), { locationHint: "eeur" });
}

// uses is a user's own daily AI allowance, counted in uses.
export function uses(env, me) {
	return budget(env, `ai:${me.id}`);
}

export function accounts(env) {
	return env.ACCOUNTS.get(env.ACCOUNTS.idFromName("main"), { locationHint: "eeur" });
}
