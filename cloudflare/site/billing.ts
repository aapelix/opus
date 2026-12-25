import type { User } from "./account.ts";
import type { Env } from "./env.ts";
import { accounts } from "./plans.ts";

const API = "https://api.stripe.com/v1/";
const TOLERANCE = 300;
const encoder = new TextEncoder();

/** Subscription is what is read of one. Stripe has moved its end from version to version. */
interface Subscription {
	id: string;
	status: string;
	customer: string | { id: string };
	metadata?: { user?: string };
	current_period_end?: number;
	items?: { data: { current_period_end?: number }[] };
}

interface Told {
	type?: string;
	data?: { object?: { id?: string; subscription?: string; client_reference_id?: string } };
}

class StripeError extends Error {
	readonly code?: string;

	constructor(message: string, code?: string) {
		super(message);
		this.code = code;
	}
}

async function stripe<T>(env: Env, method: string, path: string, params?: Record<string, string>): Promise<T> {
	const response = await fetch(API + path, {
		method,
		headers: {
			Authorization: `Bearer ${env.STRIPE_KEY}`,
			"Stripe-Version": env.STRIPE_VERSION,
			"Content-Type": "application/x-www-form-urlencoded"
		},
		body: params ? new URLSearchParams(params) : undefined
	});
	if (response.ok) return response.json();
	const { error } = await response.json<{ error?: { message?: string; code?: string } }>();
	throw new StripeError(`stripe ${method} ${path}: ${error?.message}`, error?.code);
}

// checkout starts a Plus subscription in Stripe Checkout, with Stripe as the
// merchant of record, and gives the page to send the user to.
export async function checkout(env: Env, me: User, yearly: boolean, origin: string): Promise<string> {
	const params: Record<string, string> = {
		mode: "subscription",
		"line_items[0][price]": yearly ? env.STRIPE_PRICE_YEAR : env.STRIPE_PRICE_MONTH,
		"line_items[0][quantity]": "1",
		"managed_payments[enabled]": "true",
		client_reference_id: me.id,
		"subscription_data[metadata][user]": me.id,
		locale: "fi",
		success_url: `${origin}/tili?tilattu`,
		cancel_url: `${origin}/tili`
	};
	if (me.customer) params.customer = me.customer;
	else params.customer_email = me.email;
	return (await stripe<{ url: string }>(env, "POST", "checkout/sessions", params)).url;
}

// portal is Stripe's page for changing the card, reading receipts or cancelling.
export async function portal(env: Env, me: User, origin: string): Promise<string> {
	return (await stripe<{ url: string }>(env, "POST", "billing_portal/sessions", { customer: me.customer!, return_url: `${origin}/tili` })).url;
}

// cancel ends a subscription now, for an account being deleted.
export async function cancel(env: Env, subscription: string) {
	try {
		await stripe(env, "DELETE", `subscriptions/${encodeURIComponent(subscription)}`);
	} catch (error) {
		if (!(error instanceof StripeError) || error.code !== "resource_missing") throw error;
	}
}

// signed checks the Stripe-Signature header: an HMAC of the timestamp and the
// body, made with the endpoint's secret, no older than TOLERANCE seconds.
async function signed(secret: string, header: string | null, body: string) {
	if (!secret || !header) return false;
	const fields = header.split(",").map((f) => f.split("="));
	const t = fields.find(([k]) => k === "t")?.[1];
	if (!/^\d+$/.test(t ?? "") || Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE) return false;
	const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
	for (const [k, v] of fields) {
		if (k !== "v1" || !/^[0-9a-f]{64}$/.test(v)) continue;
		const mac = Uint8Array.from(v.match(/../g)!, (h) => parseInt(h, 16));
		if (await crypto.subtle.verify("HMAC", key, mac, encoder.encode(`${t}.${body}`))) return true;
	}
	return false;
}

// webhook takes Stripe's word that a subscription changed. It reads the
// subscription back from Stripe rather than trusting the event's copy, so
// events that come twice or out of order still leave the latest state.
export async function webhook(request: Request, env: Env) {
	if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
	const body = await request.text();
	if (!(await signed(env.STRIPE_WEBHOOK_SECRET, request.headers.get("Stripe-Signature"), body))) return new Response("bad signature", { status: 400 });
	const event: Told = JSON.parse(body);
	const object = event.data?.object ?? {};
	const id = event.type?.startsWith("customer.subscription.") ? object.id : event.type === "checkout.session.completed" ? object.subscription : null;
	if (typeof id !== "string") return new Response("ok");
	const sub = await stripe<Subscription>(env, "GET", `subscriptions/${encodeURIComponent(id)}`);
	const user = sub.metadata?.user ?? object.client_reference_id;
	if (!user) {
		console.error(`stripe: subscription ${sub.id} has no user`);
		return new Response("ok");
	}
	const end = (sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? 0) * 1000;
	const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
	if (!(await accounts(env).bill(user, { customer, subscription: sub.id, status: sub.status, end }))) console.error(`stripe: no user ${user} for ${sub.id}`);
	return new Response("ok");
}
