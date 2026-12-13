import { error, redirect } from '@sveltejs/kit';
import { api, HttpError } from '#lib/api.js';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params, url }) => {
	try {
		return { word: await api.word(fetch, params.lemma, url.searchParams.get('muoto') ?? undefined) };
	} catch (e) {
		if (e instanceof HttpError && e.status === 404) {
			const to = (e.body as { redirect?: string } | null)?.redirect;
			if (to) redirect(307, to);
		}
		error(e instanceof HttpError ? e.status : 500);
	}
};
