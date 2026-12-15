import { version } from '$app/env';
import type {
	BrowsePage,
	Daily,
	Mark,
	Piece,
	Redirect,
	SearchPage,
	Suggestion,
	Suggestions,
	TextRequest,
	WordPage,
	WordRequest
} from './types.js';

type Fetch = typeof fetch;

export class HttpError extends Error {
	constructor(
		readonly status: number,
		readonly body: unknown
	) {
		super(`HTTP ${status}`);
	}
}

async function json<T>(res: Response): Promise<T> {
	if (!res.ok) throw new HttpError(res.status, await res.json().catch(() => null));
	return res.json() as Promise<T>;
}

function get<T>(f: Fetch, path: string, params: Record<string, string | undefined> = {}): Promise<T> {
	const q = new URLSearchParams({ v: version });
	for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
	return f(`${path}?${q}`).then(json<T>);
}

function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
	return fetch(path, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
		signal
	}).then(json<T>);
}

export const isRedirect = (x: object): x is Redirect => 'redirect' in x;

export const api = {
	word: (f: Fetch, lemma: string, muoto?: string) =>
		get<WordPage>(f, `/api/word/${encodeURIComponent(lemma)}`, { muoto }),
	search: (f: Fetch, q: string) => get<SearchPage | Redirect>(f, '/api/search', { q }),
	suggest: (q: string, signal?: AbortSignal) =>
		get<Suggestion[]>((u) => fetch(u, { signal }), '/api/suggest', { q }),
	browse: (f: Fetch, p: { q?: string; lahde?: string; jarj?: string; sivu?: string }) =>
		get<BrowsePage>(f, '/api/browse', p),
	daily: (f: Fetch) => get<Daily | null>(f, '/api/daily'),
	funny: (body: TextRequest, signal?: AbortSignal) => post<Piece[]>('/api/funny', body, signal),
	marks: (text: string, signal?: AbortSignal) =>
		post<Mark[]>('/api/marks', { text, seed: 0 } satisfies TextRequest, signal),
	alternatives: (body: WordRequest, signal?: AbortSignal) =>
		post<Suggestions>('/api/alternatives', body, signal)
};

export const wordUrl = (w: string) => `/w/${encodeURIComponent(w)}`;
