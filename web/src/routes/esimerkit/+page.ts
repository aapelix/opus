import { api } from '#lib/api.js';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => {
	const p = url.searchParams;
	return {
		res: await api.browse(fetch, {
			q: p.get('q') ?? undefined,
			lahde: p.get('lahde') ?? undefined,
			jarj: p.get('jarj') ?? undefined,
			sivu: p.get('sivu') ?? undefined
		})
	};
};
