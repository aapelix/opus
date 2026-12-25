import type { Env } from "./env.ts";
import { budget } from "./plans.ts";

const TEXT_MAX = 2000; // as in sana/pages/virhe.html
const WORD_MAX = 100;
const BODY_MAX = 16_384;
const PER_DAY = 100;
const ODD = /\p{C}/u;

function reply(body: unknown, status = 200) {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

const isWord = (s: unknown) => typeof s === "string" && s.trim() !== "" && s.length <= WORD_MAX && !ODD.test(s);

// clean checks what a browser sent, or gives null.
function clean(body: any) {
	const { word, form = "", text } = body ?? {};
	if (!isWord(word) || (form !== "" && !isWord(form)) || typeof text !== "string" || text.length > TEXT_MAX) return null;
	const said = text.replace(/\r\n?/g, "\n").replace(/[^\P{C}\n\t]/gu, "").trim();
	return said ? { word, form, text: said } : null;
}

// report answers POST /api/virhe: it mails what a reader says is wrong on a
// word's page. PER_DAY is for all readers, so that no one can fill the inbox.
export async function report(request: Request, env: Env) {
	if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
	const { origin } = new URL(request.url);
	if (request.headers.get("Origin") !== origin) return reply({ error: "forbidden" }, 403);
	const who = request.headers.get("CF-Connecting-IP") ?? "anyone";
	if (!(await env.REPORTS.limit({ key: who })).success) return reply({ error: "busy" }, 429);
	if (Number(request.headers.get("Content-Length") ?? 0) > BODY_MAX) return reply({ error: "too large" }, 413);
	let sent: ReturnType<typeof clean> | undefined;
	try {
		sent = clean(await request.json());
	} catch {}
	if (!sent) return reply({ error: "bad request" }, 400);
	const page = `${origin}/w/${encodeURIComponent(sent.word)}${sent.form && `?muoto=${encodeURIComponent(sent.form)}`}`;
	try {
		if ((await budget(env, "reports").change(1, PER_DAY)) === null) return reply({ error: "busy" }, 429);
		await env.EMAIL.send({
			to: env.MAIL_TO,
			from: { email: env.MAIL_FROM, name: "aaropus" },
			subject: `Virhe sanassa ${sent.word}`,
			text: `${page}\n\n${sent.text}\n`
		});
	} catch (error) {
		console.error(error);
		return reply({ error: "unavailable" }, 503);
	}
	return reply({ ok: true });
}
