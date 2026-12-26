import { DurableObject } from "cloudflare:workers";
import { type User, user } from "./account.ts";
import { type Allowance, type Said, fields, reply } from "./api.ts";
import type { Env } from "./env.ts";
import { allowance, ANYONE, budget, FREE_ALL, share, uses } from "./plans.ts";

/** Job is one use of an AI tool: its text, and its cost in units of RESERVE. */
export interface Job {
	text: string;
	cost: number;
	error?: undefined;
}

interface Refusal {
	error: string;
	status?: number;
}

interface Model<J> {
	name: string;
	options: { max_completion_tokens: number; chat_template_kwargs?: { enable_thinking: boolean } };
	system(job: J): string;
	/** read turns an answer into the reply, or into nothing if it can't. */
	read(said: string, job: J): Said | "" | false;
}

export interface Task<J = Job> {
	read(body: Record<string, unknown>, me: User | null): J | Refusal;
	/** prepare adds to a job what its models are told besides. */
	prepare?(job: J, env: Env): Promise<void>;
	models: Model<J>[];
}

/** Completion is what is read of the answer of a model. */
interface Completion {
	choices?: { finish_reason?: string; message?: { content?: string | null } }[];
	usage?: { neurons?: number };
}

interface Pool {
	budget: ReturnType<typeof budget>;
	limit: number;
	out: string;
}

interface Use {
	day: string;
	used: number;
}

// Every AI tool runs through ask, so they all draw on one daily allowance. A
// signed-in user has their own; the shared pools keep the bill down for
// everyone else. All are counted in neurons: a request reserves RESERVE for
// each unit of its cost, then settles at what the model actually took.
const RESERVE = 100;
const PATIENCE = 25_000;

export const DEEPSEEK = { name: "@cf/deepseek-ai/deepseek-v4.1-flash-1214", options: { max_completion_tokens: 6000 } };
export const GEMMA = { name: "@cf/google/gemma-4-26b-a4b-it", options: { max_completion_tokens: 3000, chat_template_kwargs: { enable_thinking: false } } };

const today = () => new Date().toISOString().slice(0, 10);

export class Budget extends DurableObject<Env> {
	async used() {
		const now = await this.ctx.storage.get<Use>("today");
		return now?.day === today() ? now.used : 0;
	}

	// change adds amount to today's use and gives the new total, or null
	// when that would pass limit. If open, it only needs limit not yet
	// reached.
	async change(amount: number, limit = Infinity, open = false) {
		const day = today();
		const now = await this.ctx.storage.get<Use>("today");
		const used = now?.day === day ? now.used : 0;
		if (open ? used >= limit : used + amount > limit) return null;
		const next = Math.max(0, used + amount);
		await this.ctx.storage.put("today", { day, used: next });
		return next;
	}
}

// pools are the shared neuron budgets a request also draws on. Each says who
// ran out when it does.
function pools(env: Env, me: User | null): Pool[] {
	if (!me) return [{ budget: budget(env, "main"), limit: ANYONE, out: "anyone" }];
	return me.paid ? [] : [{ budget: budget(env, "users"), limit: FREE_ALL, out: "all" }];
}

// reserve takes amount from every pool, or from none and says which ran out.
async function reserve(from: Pool[], amount: number) {
	const taken: Pool[] = [];
	for (const b of from) {
		if ((await b.budget.change(amount, b.limit)) === null) {
			await Promise.all(taken.map((t) => t.budget.change(-amount))).catch(console.error);
			return b.out;
		}
		taken.push(b);
	}
}

async function whoever(request: Request, env: Env) {
	try {
		return await user(request, env);
	} catch (error) {
		console.error(error);
		return null;
	}
}

function late(ms: number) {
	let timer: number;
	const promise = new Promise<never>((_, fail) => (timer = setTimeout(fail, ms, new Error("ai: too slow"))));
	return { promise, stop: () => clearTimeout(timer) };
}

// run asks one model. A job of more uses gets more time and tokens.
async function run(env: Env, model: Model<Job>, job: Job) {
	const wait = late(PATIENCE * job.cost);
	const options = { ...model.options };
	if (options.max_completion_tokens) options.max_completion_tokens *= job.cost;
	try {
		const out: Completion = await Promise.race([
			env.AI.run(model.name, {
				messages: [
					{ role: "system", content: model.system(job) },
					{ role: "user", content: job.text }
				],
				...options
			}),
			wait.promise
		]);
		const choice = out.choices?.[0];
		if (choice?.finish_reason === "length") throw new Error(`${model.name}: cut off`);
		const said = model.read((choice?.message?.content ?? "").replace(/^\s*<think>[\s\S]*?<\/think>/, "").trim(), job);
		if (!said) throw new Error(`${model.name}: no usable answer`);
		return { said, neurons: out.usage?.neurons };
	} finally {
		wait.stop();
	}
}

// usage answers GET /api/ai with how much of today's allowance the
// signed-in user has used, in percent.
export async function usage(request: Request, env: Env) {
	if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
	const me = await whoever(request, env);
	if (!me) return reply<Allowance>({});
	return reply<Allowance>({ plus: Boolean(me.paid), used: share(await uses(env, me).used(), allowance(me)) });
}

// ask answers a POST for an AI tool. A task turns the body into a job with
// its text and cost (read), may look up more for it (prepare), and lists the
// models to try in turn (models); each model gives its system prompt for a
// job and reads its answer into the reply, or into nothing to try the next.
export async function ask(request: Request, env: Env, task: Task) {
	if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
	const me = await whoever(request, env);
	const who = me ? `user:${me.id}` : (request.headers.get("CF-Connecting-IP") ?? "anyone");
	if (!(await env.ASKS.limit({ key: who })).success) return reply({ error: "slow down" }, 429);
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return reply({ error: "bad request" }, 400);
	}
	const job = task.read(fields(body), me);
	if (job.error !== undefined) return reply({ error: job.error }, job.status ?? 400);
	const amount = RESERVE * job.cost;
	const plus = Boolean(me?.paid);
	const mine = me && uses(env, me);
	const limit = me ? allowance(me) : 0;
	if (mine && (await mine.change(amount, limit, true)) === null) {
		return reply<Allowance>({ error: "used", out: "user", plus, used: 100 }, 429);
	}
	const from = pools(env, me);
	let said: Said | undefined;
	let spent = 0;
	let out: string | undefined;
	let used: unknown;
	try {
		await task.prepare?.(job, env);
		for (const model of task.models) {
			out = await reserve(from, amount);
			if (out) break;
			spent = amount;
			try {
				const got = await run(env, model, job);
				said = got.said;
				if (typeof got.neurons === "number") spent = got.neurons;
			} catch (error) {
				console.error(error);
			}
			await Promise.all(from.map((b) => b.budget.change(spent - amount))).catch(console.error);
			if (said) break;
		}
	} finally {
		if (mine) used = await mine.change((said ? spent : 0) - amount).catch(console.error);
	}
	if (out && out !== "all") return reply<Allowance>({ error: "used", out }, 429);
	if (!said) return reply({ error: "unavailable" }, 503);
	return reply<Said & Allowance>(typeof used === "number" ? { ...said, plus, used: share(used, limit) } : said);
}
