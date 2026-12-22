// Asks the live engine and `sana serve` the same things and compares the
// answers: node engine/parity.mjs <sana> <data> <dist>
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { Wasm } from "../cloudflare/engine/wasm.js";

const [sana, data, dist] = process.argv.slice(2);
const PORT = 3999;
const ROUNDS = 40; // as in cloudflare/engine/index.js
const HEADERS = ["content-type", "cache-control", "cloudflare-cdn-cache-control", "location", "x-content-type-options"];

const file = (name) => {
	const path = `${dist}/engine/${name}`;
	return existsSync(path) ? new Uint8Array(readFileSync(path)).buffer : undefined;
};

/** open starts an engine with every block at hand, or with none. */
function open(whole) {
	const got = new Map();
	const peek = (name) => got.get(name) ?? (whole ? file(name) : undefined);
	const engine = new Wasm(new WebAssembly.Module(readFileSync(`${dist}/engine.wasm`)), JSON.parse(readFileSync(`${dist}/data.json`)), peek);
	engine.parts().forEach(({ name, at }) => engine.put(at, file(name)));
	engine.start();
	return (...ask) => {
		got.clear();
		for (let i = 0; i < ROUNDS; i++) {
			const answer = engine.handle(...ask);
			if (!answer.missing) return show(answer.status, new Headers(answer.headers), new TextDecoder().decode(answer.body));
			answer.missing.forEach((name) => got.set(name, file(name)));
		}
		return "too many rounds";
	};
}

const show = (status, headers, body) => [status, ...HEADERS.map((h) => `${h}: ${headers.get(h)}`), body].join("\n");

async function go(method, path, body) {
	const r = await fetch(`http://localhost:${PORT}${path}`, { method, body, redirect: "manual" });
	return show(r.status, r.headers, await r.text());
}

async function sentences() {
	const pages = await Promise.all([1, 90, 900, 4000, 9000, 14000].map((n) => go("GET", `/esimerkit?sivu=${n}`)));
	const texts = pages.flatMap((p) => [...p.matchAll(/<p class="text">(.*?)<\/p>/g)].map((m) => m[1]));
	return texts.map((t) => t.replace(/<.*?>/g, "").replaceAll("&#34;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&"));
}

async function* asks() {
	const words = "|kala|kala*|\"pitkin matkaa\"|\"ja on\"|\"ei se, joka\"|a*|ja|kis* kas*|syödä leipää|\"kuin kala\" vesi|xyzzy|\"-\"|k* s* t* p* v* m* h* a*|<b>&'";
	for (const q of words.split("|"))
		for (const lahde of ["", "kirjat", "sananlaskut"])
			for (const jarj of ["", "aakkoset", "lyhyin", "pisin", "uusin", "vanhin"])
				for (const sivu of ["", "40"]) yield ["GET", `/esimerkit?${new URLSearchParams({ q, lahde, jarj, sivu })}`];
	const lines = await sentences();
	for (const w of ["", "ka", "kissan", "kisss", "kalamaljakko", "ei", "xqzw", "Kuusi", "talossanikin", ...lines.map((l) => l.split(" ").at(-1))]) {
		const q = encodeURIComponent(w);
		yield ["GET", `/s?q=${q}`];
		yield ["GET", `/api/suggest?q=${encodeURIComponent(w.slice(0, 4))}`];
		if (/^\p{L}+$/u.test(w)) yield ["GET", `/api/form/kissa/${q}`];
	}
	for (const [i, text] of lines.entries()) {
		const typos = text.replace(/(\p{L}{3})(\p{L})/gu, (all, a, b, at) => (at % 5 ? all : a + b + b));
		for (const [path, body] of [
			["read", { text }],
			["marks", { text }],
			["spell", { text: typos }],
			["alternatives", { sentence: text, word: text.split(" ")[i % 3] ?? "" }],
			["funny", { text, seed: i, seen: [i, 2 * i], amount: (i % 7) - 3, tone: (i % 5) - 2, rude: (i % 3) - 1 }]
		])
			yield ["POST", `/api/${path}`, JSON.stringify(body)];
	}
	for (const body of ["", "{", "[]", '{"text":1}', '{"text":"a","x":2}', '{"text":"\\ud800"}', JSON.stringify({ text: "ä".repeat(10_001) })])
		for (const path of ["read", "funny"]) yield ["POST", `/api/${path}`, body];
	yield ["GET", "/api/nothing"];
}

const server = spawn(sana, ["serve", data], { env: { ...process.env, PORT }, stdio: ["ignore", "ignore", "inherit"] });
try {
	while (!(await fetch(`http://localhost:${PORT}/api/suggest`).catch(() => {}))) await new Promise((r) => setTimeout(r, 200));
	const engines = { whole: open(true), empty: open(false) };
	let asked = 0;
	for await (const ask of asks()) {
		asked++;
		const want = await go(...ask);
		for (const [name, engine] of Object.entries(engines)) {
			if (engine(...ask) === want) continue;
			process.exitCode = 1;
			console.log(`${name}: ${ask.join(" ").slice(0, 200)} differs`);
		}
	}
	console.log(`${asked} asked`);
} finally {
	server.kill();
}
