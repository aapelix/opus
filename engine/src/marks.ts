/** Finds what is wrong with the spaces and punctuation of a text. */

import type { Issue } from "./spell.ts";

/** Rule finds a mistake and gives what to write in its place, if it knows, or nothing if the text is fine after all. */
interface Rule {
	kind: Issue["kind"];
	wrong: RegExp;
	fix?: (found: RegExpMatchArray) => string | undefined;
}

const LINK = /\S*(?::\/\/|@|www\.)\S*/giu;
/** UNITS are what a space goes before after a number. */
const UNITS = "%|‰|€|°C|euroa?|e|kg|g|mg|km|m|cm|mm|l|dl|ml|cl|kWh|kW|W|V|Hz|GB|MB|kB|TB|min|h|s|snt|kpl|v";

const RULES: Rule[] = [
	{ kind: "space", wrong: /(?<=\S)[ \u00a0]{2,}(?=\S)/gu, fix: () => " " },
	{ kind: "space", wrong: /(?<=[\p{L}\d)"”%€])[ \u00a0]+([,;])(?=\p{L})/gu, fix: (m) => `${m[1]} ` },
	{ kind: "space", wrong: /(?<=[\p{L}\d)"”%€])[ \u00a0]+([,;!?]+(?!\p{L})|[.:](?![.\p{L}\d)(DPOp|/]))(?![)(DPOp|/])/gu, fix: (m) => m[1] },
	{ kind: "space", wrong: /(?<=\p{L}{2})([,;])(?=\p{L}{2})/gu, fix: (m) => `${m[1]} ` },
	{ kind: "space", wrong: /(?<=\p{Ll}{2})([.!?])(?=\p{Lu}\p{Ll}*(?![\p{L}.]))/gu, fix: (m) => `${m[1]} ` },
	{ kind: "space", wrong: /(?<![:;=8'-])\([ \u00a0]+(?=[\p{L}\d])/gu, fix: () => "(" },
	{ kind: "space", wrong: /(?<=[\p{L}\d.!?])[ \u00a0]+\)/gu, fix: () => ")" },
	{ kind: "space", wrong: new RegExp(`(?<![\\p{L}\\d.,:/_-])(\\d+(?:,\\d+)?)(${UNITS})(?![\\p{L}\\d:/_-])`, "gu"), fix: (m) => `${m[1]} ${m[2]}` },
	{ kind: "mark", wrong: /,(?:[ \u00a0]?,)+/gu, fix: () => "," },
	{ kind: "mark", wrong: /(?<!\.)\.\.(?!\.)/gu, fix: () => "." },
	{ kind: "mark", wrong: /\.{4,}/gu, fix: () => "…" },
	{ kind: "mark", wrong: /,(?=[.!?])|(?<=[!?]),(?=\s)/gu, fix: () => "" },
	{ kind: "pair", wrong: /(?<![:;=8'-])\((?=[^()\n]*$)/gmu },
	{ kind: "pair", wrong: /(?<=^[^"\n]*)(?<!\d)"(?=[^"\n]*$)/gmu },
	{ kind: "dash", wrong: /(?<=[\p{L}\d,.!?)"”][ \u00a0])-(?=[ \u00a0][\p{L}\d("”])/gu, fix: () => "–" },
	{ kind: "dash", wrong: /(?<![\p{L}\d.,:/+–-])([1-9]\d{0,3})-([1-9]\d{0,3})(?![\p{L}\d:/+–-])/gu, fix: (m) => (+m[1] < +m[2] ? `${m[1]}–${m[2]}` : undefined) },
	{ kind: "time", wrong: /(?<=\b(?:klo|kello)[ \u00a0])(\d{1,2}):(\d\d)(?![\d:])/giu, fix: (m) => `${m[1]}.${m[2]}` },
];

export function marks(text: string): Issue[] {
	const links = Array.from(text.matchAll(LINK), (m) => [m.index, m.index + m[0].length]);
	return RULES.flatMap(({ kind, wrong, fix }) =>
		Array.from(text.matchAll(wrong)).flatMap((m): Issue[] => {
			const [start, end] = [m.index, m.index + m[0].length];
			const s = fix?.(m);
			return (fix && s === undefined) || links.some(([from, to]) => start < to && end > from) ? [] : [{ start, end, kind, fixes: s === undefined ? [] : [s] }];
		}),
	);
}
