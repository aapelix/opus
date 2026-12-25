/** What dist/shell.json has for the worker of the site. */

/**
 * Shell is a page cut where its slots go. slots names them: for an account
 * page n note, e email, u used, d until, and for the page of a word t title,
 * d description, w word, p path, q query, m main.
 */
export interface Shell {
	parts: string[];
	slots: string;
}

export interface Shells {
	/** pages are those that are the same for everyone, by name. */
	pages: Record<string, string>;
	account: Record<"signIn" | "code" | "ownFree" | "ownPlus", Shell>;
	missing: string;
	word: Shell;
	/** days is how many games there are, and packs how many files the words are in. */
	days: number;
	files: string;
	packs: number;
	version: string;
}
