/** Styles in TypeScript, written as CSS into the pages. */

import type { AtRule, Properties } from "csstype";

type Rule = Properties & { [name: `--${string}`]: string | number };

/** Styles are rules by their selector. Those in an at-rule are by the at-rule first. */
export interface Styles {
	[selector: string]: Rule | Styles;
}

const kebab = (name: string) => (name.startsWith("--") ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
const short = (s: string) => s.replace(/, /g, ",").replace(/ > /g, ">");

/** css writes styles as CSS without needless spaces. */
export function css(styles: Styles | Rule | AtRule.FontFace): string {
	const all = Object.entries(styles).map(([k, v]) => (typeof v === "object" ? `${short(k)}{${css(v)}}` : `${kebab(k)}:${short(String(v))};`));
	return all.join("").replace(/;$/, "");
}
