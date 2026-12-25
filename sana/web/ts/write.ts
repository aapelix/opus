/** What the pages with a text to write share. */

import { el, send } from "./dom.ts";

export const area = el<HTMLTextAreaElement>("text");
export const status = el("status");
const KEY = area.dataset.keep ?? "sana-text";

try {
	area.value = sessionStorage.getItem(KEY) ?? "";
} catch {}

export function keep(): void {
	try {
		sessionStorage.setItem(KEY, area.value);
	} catch {}
}

/** Refusal is an answer that is not one. */
export class Refusal extends Error {
	readonly res: Response;

	constructor(res: Response) {
		super(`HTTP ${res.status}`);
		this.res = res;
	}
}

export async function post<T>(path: string, body: unknown, signal: AbortSignal): Promise<T> {
	const res = await send(path, body, { signal });
	if (!res.ok) throw new Refusal(res);
	return (res.headers.get("Content-Type")?.includes("json") ? res.json() : res.text()) as Promise<T>;
}

/** replace puts s in place of a part of the text so that undo can take it back. */
export function replace(start: number, end: number, s: string): void {
	area.focus();
	area.setSelectionRange(start, end);
	if (document.execCommand(s ? "insertText" : "delete", false, s)) return;
	area.setRangeText(s, start, end, "end");
	area.dispatchEvent(new Event("input"));
}

export async function copy(text: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
		status.textContent = "Kopioitu.";
	} catch {
		status.textContent = "Kopiointi ei onnistunut.";
	}
}
