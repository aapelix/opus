import { createInterface } from "node:readline";
import { indexOf, openDict, type Index } from "./engine.ts";
import * as etym from "./etym.ts";
import { harmony } from "./harvest/harmony.ts";
import { harvest } from "./harvest/index.ts";
import { modernise } from "./harvest/old.ts";
import { readings } from "./harvest/readings.ts";
import * as lexicon from "./lexicon.ts";
import * as sayings from "./sayings.ts";
import { exportSite } from "./site.ts";

/** answer prints what f says of each line it is given. */
async function answer(data: string, f: (ix: Index, line: string) => string): Promise<void> {
	const ix = indexOf(openDict(data));
	for await (const line of createInterface({ input: process.stdin })) console.log(f(ix, line));
}

type Command = (...args: string[]) => unknown;

/** COMMANDS has each with what it takes. */
const COMMANDS: Record<string, [string, Command]> = {
	export: ["<data> <dist>", exportSite],
	build: ["<tsv...> <data>", (...args) => lexicon.build(args.slice(0, -1), args.at(-1)!)],
	inflect: ["<data>", lexicon.inflect],
	extend: ["<data>", lexicon.extend],
	"build-senses": ["<jsonl...> <data>", (...args) => sayings.build(args.slice(0, -1), args.at(-1)!)],
	"add-sayings": ["<sayings.jsonl> <data>", sayings.add],
	"build-etym": ["<etym.jsonl> <data>", etym.build],
	harvest: ["<data> <sentences.jsonl...> <examples.jsonl>", (data, ...args) => harvest(data, args.slice(0, -1), args.at(-1)!)],
	harmony: ["<data> <sentences.jsonl...>", (data, ...files) => harmony(data, files)],
	readings: ["<data> <sentences.jsonl...>", (data, ...files) => readings(data, files)],
	modernise: ["<data>", (data) => answer(data, (ix, l) => `${l}\n  -> ${modernise(ix, l, false)}`)],
	lookup: ["<data>", (data) => answer(data, (ix, l) => `${l}\t${ix.exact(l).map((h) => h.lemma)}`)],
};

/** fits is true if a command takes so many arguments. */
function fits(takes: string, n: number): boolean {
	const least = takes.split(" ").length;
	return takes.includes("...") ? n >= least : n === least;
}

const [name, ...args] = process.argv.slice(2);
const command = Object.hasOwn(COMMANDS, name ?? "") ? COMMANDS[name] : undefined;
if (command && fits(command[0], args.length)) {
	await command[1](...args);
} else {
	console.error(`usage:\n${Object.entries(COMMANDS).map(([name, [takes]]) => `  sana ${name} ${takes}`).join("\n")}`);
	process.exitCode = 1;
}
