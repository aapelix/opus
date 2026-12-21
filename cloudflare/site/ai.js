import { DurableObject } from "cloudflare:workers";
import { user } from "./account.js";
import { allowance, ANYONE, budget, FREE_ALL, uses } from "./plans.js";

// Every AI tool runs through ask, so they all draw on one daily allowance. A
// signed-in user has a count of uses a day; a request costs one use or more.
// The shared pools, counted in neurons, keep the bill down for everyone else.
const RESERVE = 100;
const PATIENCE = 25_000;

export const DEEPSEEK = { name: "@cf/deepseek-ai/deepseek-v4.1-flash-1214", options: { max_completion_tokens: 6000 } };
export const GEMMA = { name: "@cf/google/gemma-4-26b-a4b-it", options: { max_completion_tokens: 3000, chat_template_kwargs: { enable_thinking: false } } };

const today = () => new Date().toISOString().slice(0, 10);

export class Budget extends DurableObject {
	async used() {
		const now = await this.ctx.storage.get("today");
		return now?.day === today() ? now.used : 0;
	}

	// change adds amount to today's use and gives the new total, or null
	// when that would pass limit.
	async change(amount, limit = Infinity) {
		const day = today();
		const now = await this.ctx.storage.get("today");
		const used = now?.day === day ? now.used : 0;
		if (used + amount > limit) return null;
		const next = Math.max(0, used + amount);
		await this.ctx.storage.put("today", { day, used: next });
		return next;
	}
}

// pools are the shared neuron budgets a request also draws on. Each says who
// ran out when it does.
function pools(env, me) {
	if (!me) return [{ budget: budget(env, "main"), limit: ANYONE, out: "anyone" }];
	return me.paid ? [] : [{ budget: budget(env, "users"), limit: FREE_ALL, out: "all" }];
}

// reserve takes amount from every pool, or from none and says which ran out.
async function reserve(from, amount) {
	const taken = [];
	for (const b of from) {
		if ((await b.budget.change(amount, b.limit)) === null) {
			await Promise.all(taken.map((t) => t.budget.change(-amount))).catch(console.error);
			return b.out;
		}
		taken.push(b);
	}
}

async function whoever(request, env) {
	try {
		return await user(request, env);
	} catch (error) {
		console.error(error);
		return null;
	}
}

function reply(body, status = 200) {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function late(ms) {
	let timer;
	const promise = new Promise((_, fail) => (timer = setTimeout(fail, ms, new Error("ai: too slow"))));
	return { promise, stop: () => clearTimeout(timer) };
}

// run asks one model. A job of more uses gets more time and tokens.
async function run(env, model, job) {
	const wait = late(PATIENCE * job.cost);
	const options = { ...model.options };
	if (options.max_completion_tokens) options.max_completion_tokens *= job.cost;
	try {
		const out = await Promise.race([
			env.AI.run(model.name, {
				messages: [
					{ role: "system", content: model.system(job) },
					{ role: "user", content: job.text }
				],
				...options
			}),
			wait.promise
		]);
		const choice = out?.choices?.[0];
		if (choice?.finish_reason === "length") throw new Error(`${model.name}: cut off`);
		const said = model.read((choice?.message?.content ?? "").replace(/^\s*<think>[\s\S]*?<\/think>/, "").trim(), job);
		if (!said) throw new Error(`${model.name}: no usable answer`);
		return { said, neurons: out.usage?.neurons };
	} finally {
		wait.stop();
	}
}

// usage answers GET /api/ai with the signed-in user's count for today.
export async function usage(request, env) {
	if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
	const me = await whoever(request, env);
	if (!me) return reply({});
	return reply({ plus: Boolean(me.paid), used: await uses(env, me).used(), limit: allowance(me) });
}

// ask answers a POST for an AI tool. A task says who may use it (plus), turns
// the body into a job with its text and cost in uses (read), and lists the
// models to try in turn (models); each model gives its system prompt for a
// job and reads its answer into the reply, or into nothing to try the next.
export async function ask(request, env, task) {
	if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
	const me = await whoever(request, env);
	if (task.plus && !me?.paid) return reply({ error: "plus" }, 403);
	const who = me ? `user:${me.id}` : (request.headers.get("CF-Connecting-IP") ?? "anyone");
	if (!(await env.ASKS.limit({ key: who })).success) return reply({ error: "slow down" }, 429);
	let body;
	try {
		body = await request.json();
	} catch {
		return reply({ error: "bad request" }, 400);
	}
	const job = task.read(body ?? {}, me);
	if (job.error) return reply({ error: job.error }, job.status ?? 400);
	let count = {};
	if (me) {
		const mine = uses(env, me);
		const limit = allowance(me);
		const used = await mine.change(job.cost, limit);
		if (used === null) return reply({ error: "used", out: "user", plus: Boolean(me.paid), used: await mine.used(), limit }, 429);
		count = { plus: Boolean(me.paid), used, limit };
	}
	const from = pools(env, me);
	const amount = RESERVE * job.cost;
	let answered = false;
	try {
		for (const model of task.models) {
			const out = await reserve(from, amount);
			if (out === "all") break;
			if (out) return reply({ error: "used", out }, 429);
			let spent = amount;
			try {
				const { said, neurons } = await run(env, model, job);
				if (Number.isFinite(neurons)) spent = neurons;
				answered = true;
				return reply({ ...said, ...count });
			} catch (error) {
				console.error(error);
			} finally {
				await Promise.all(from.map((b) => b.budget.change(spent - amount))).catch(console.error);
			}
		}
		return reply({ error: "unavailable" }, 503);
	} finally {
		if (me && !answered) await uses(env, me).change(-job.cost).catch(console.error);
	}
}
