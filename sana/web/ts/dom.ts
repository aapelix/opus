/** What the scripts of several pages share. */

/** $ finds an element that is sure to be on the page. */
export const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;

export const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll<T>(s)];

export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** within gives the element around the target of an event. */
export const within = <T extends HTMLElement = HTMLElement>(e: Event, s: string) => (e.target as Element).closest<T>(s);

type Tags = HTMLElementTagNameMap;
export type Props<K extends keyof Tags> = { [P in keyof Tags[K]]?: Tags[K][P] | null };
export type Kid = Node | string | undefined;

/** make creates an element, without the kids that are not there. */
export function make<K extends keyof Tags>(tag: K, props: Props<K> = {}, ...kids: Kid[]): Tags[K] {
	const node = Object.assign(document.createElement(tag), props) as Tags[K];
	node.append(...kids.filter((k) => k !== undefined));
	return node;
}

export const button = (text: string, onclick: (e: MouseEvent) => unknown, props: Props<"button"> = {}) => make("button", { type: "button", onclick, ...props }, text);

/** look links to the page of a word. */
export const look = (word: string, text = word) => make("a", { href: `/w/${encodeURIComponent(word)}` }, text);

/** recall reads what was stored in this browser, if anything can be. */
export function recall<T>(key: string): T | undefined {
	try {
		return JSON.parse(localStorage.getItem(key)!) ?? undefined;
	} catch {}
}

/** store keeps a value in this browser, or forgets it if there is none. */
export function store(key: string, value?: unknown): void {
	try {
		if (value === undefined) localStorage.removeItem(key);
		else localStorage.setItem(key, JSON.stringify(value));
	} catch {}
}

/** send posts JSON. */
export const send = (path: string, body: unknown, init: RequestInit = {}) =>
	fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...init });

export const isAbort = (error: unknown) => error instanceof Error && error.name === "AbortError";

/** onceShown runs f when the page is shown, which a prerendered page may never be. */
export function onceShown(f: () => void): void {
	if (document.prerendering) document.addEventListener("prerenderingchange", f, { once: true });
	else f();
}

declare global {
	interface Document {
		prerendering?: boolean;
	}
	interface WindowEventMap {
		mine: Event;
		ai: Event;
	}
}
