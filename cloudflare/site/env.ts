import type { Accounts } from "./account.ts";
import type { Budget } from "./ai.ts";
import type { Library } from "./index.ts";

/** Env is what wrangler.jsonc binds, and the two secrets of Stripe. */
export interface Env {
	LIBRARY: DurableObjectNamespace<Library>;
	BUDGET: DurableObjectNamespace<Budget>;
	ACCOUNTS: DurableObjectNamespace<Accounts>;
	ENGINE: Fetcher;
	AI: Ai;
	ASKS: RateLimit;
	LOGINS: RateLimit;
	SYNCS: RateLimit;
	REPORTS: RateLimit;
	EMAIL: SendEmail;
	MAIL_FROM: string;
	MAIL_TO: string;
	STRIPE_VERSION: string;
	STRIPE_PRICE_MONTH: string;
	STRIPE_PRICE_YEAR: string;
	STRIPE_KEY: string;
	STRIPE_WEBHOOK_SECRET: string;
	ASSETS: Fetcher;
}
