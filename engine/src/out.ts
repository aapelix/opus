/** Writes HTML and addresses. */

const MARKS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&#34;", "'": "&#39;" };
const POS = [
	"substantiivi", "adjektiivi", "verbi", "adverbi", "interjektio", "pronomini", "numeraali", "konjunktio", "prepositio", "postpositio",
	"lyhenne", "kieltoverbi",
];

/** esc writes text for HTML. */
export function esc(s: string): string {
	return /[&<>"']/.test(s) ? s.replace(/[&<>"']/g, (c) => MARKS[c]) : s;
}

/** bold writes text in which **two stars** mark what is bold. */
export function bold(s: string): string {
	return s
		.split("**")
		.map((p, i) => (i % 2 ? `<b>${esc(p)}</b>` : esc(p)))
		.join("");
}

/** spaced writes a number with a no-break space before each three digits. */
export function spaced(n: number): string {
	return String(n).replace(/\B(?=(\d{3})+$)/g, "\u00a0");
}

const percent = (c: string) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`;

/** path escapes text for the path of an address. */
export function path(s: string): string {
	return encodeURIComponent(s.toWellFormed()).replace(/[_.!~*'()]/g, percent);
}

/** query escapes text for the query of an address. */
export function query(s: string): string {
	return encodeURIComponent(s.toWellFormed()).replace(/[!*'()]/g, percent).replaceAll("%20", "+");
}

/** word gives the address of a word's page. */
export function word(lemma: string): string {
	return `/w/${path(lemma)}`;
}

/** link writes a link to a word's page. end ends its start tag. */
export function link(lemma: string, end = '">'): string {
	return `<a href="${word(lemma)}${end}${esc(lemma)}</a>`;
}

/** source writes a link to where an example is from. */
export function source(url: string, name: string, end = '">'): string {
	const isSafe = !url.includes(":") || /^[^:]*\//.test(url) || /^(https?|mailto|tel|ftps?):/i.test(url);
	return `<a href="${esc(isSafe ? url : "about:invalid#TemplFailedSanitizationURL")}${end}${esc(name)}</a>`;
}

export function posNames(pos: number): string {
	return POS.filter((_, i) => (pos >> i) & 1).join(", ");
}
