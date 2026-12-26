/** What the pages are made of. */

import type { VNode } from "preact";
import type { Styles } from "./style.ts";

/** File is a file that a page can name. */
export type File = "logo.png" | "preview.png" | "KatagamiSans.woff2" | "KatagamiSansRare.woff2" | "spell.bin" | "edit.bin";

/** Site is what a page must know of the site it is on. */
export interface Site {
	host: string;
	/** version is the commit it was built from, with a + if there were changes on top. */
	version: string;
	path(name: File): string;
	/** script gives the address of what is bundled from a file. */
	script(file: string): string;
}

/** Meta is what a page says of itself. */
export interface Meta {
	title: string;
	description?: string;
	path?: string;
	/** asks is the query of its address, which the canonical one is without. */
	asks?: string;
	/** styles are those that the page has besides the common ones. */
	styles?: Styles[];
	/** script is the file of its script. Import it with { type: "file" }, so that it runs only in the browser. */
	script?: string;
	/** worker is the file of what the script runs in a thread of its own. */
	worker?: string;
	noindex?: boolean;
	isHome?: boolean;
	query?: string;
	hasFocus?: boolean;
}

/** Page is a page and what it needs for its content. */
export interface Page<Needs = {}> extends Meta {
	main(needs: Needs): VNode;
}
