/** What the pages are made of. */

import type { VNode } from "preact";

/** STYLES are each joined from files in web/css/. They are in the pages, so that a page shows at once. */
export const STYLES = {
	site: "site",
	account: "account",
	browse: "browse",
	funny: "write funny",
	manual: "write manual",
	translate: "write translate",
	spell: "write manual spell",
	game: "game",
	omat: "omat",
	random: "write words random",
	words: "words",
	stats: "write stats",
};

/** SCRIPTS are each bundled from the file of the same name in web/ts/. */
export const SCRIPTS = ["theme", "site", "home", "funny", "manual", "translate", "spell", "speller", "game", "omat", "random", "word", "words", "stats"] as const;

type Script = `${(typeof SCRIPTS)[number]}.js`;
/** File is a file that a page can name. */
export type File = Script | "logo.png" | "preview.png" | "KatagamiSans.woff2" | "spell.bin";

/** Site is what a page must know of the site it is on. */
export interface Site {
	host: string;
	path(name: File): string;
}

/** Meta is what a page says of itself. */
export interface Meta {
	title: string;
	description?: string;
	path?: string;
	/** asks is the query of its address, which the canonical one is without. */
	asks?: string;
	css?: Exclude<keyof typeof STYLES, "site">;
	js?: Script;
	noindex?: boolean;
	isHome?: boolean;
	query?: string;
	hasFocus?: boolean;
}

/** Page is a page and what it needs for its content. */
export interface Page<Needs = {}> extends Meta {
	main(needs: Needs): VNode;
}
