import { redirect } from '@sveltejs/kit';
import { api, isRedirect } from '#lib/api.js';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => {
	const res = await api.search(fetch, url.searchParams.get('q') ?? '');
	if (isRedirect(res)) redirect(307, res.redirect);
	return { res };
};
