import shell from '../../dist/shell.json';

const DAY = 86_400;
const WARM = 300_000;
const ETAG = `W/"${shell.version}"`;
const encoder = new TextEncoder();
const pages = {
	'/tietoa': 'tietoa',
	'/tyhmennys': 'tyhmennys',
	'/tyhmennys/kasin': 'tyhmennys-kasin',
	'/robots.txt': 'robots.txt',
	'/sitemap.xml': 'sitemap.xml'
};

let daily;
let warmed = 0;

const asset = (env, name) => env.ASSETS.fetch(`https://site/_/${name}`);

function headers(type, browser, edge) {
	return {
		'Content-Type': type,
		'Cache-Control': `public, max-age=${browser}, s-maxage=${edge}`,
		'X-Content-Type-Options': 'nosniff',
		ETag: ETAG
	};
}

const page = (body, edge = DAY) => new Response(body, { headers: headers('text/html; charset=utf-8', Math.min(edge, 300), edge) });

function redirect(to, status = 302) {
	return new Response(null, { status, headers: { Location: to, 'Cache-Control': 'public, max-age=300' } });
}

function missing() {
	return new Response(shell.missing, {
		status: 404,
		headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff' }
	});
}

function shard(key) {
	let h = 0x811c9dc5;
	for (const b of encoder.encode(key)) h = Math.imul(h ^ b, 0x01000193);
	return (h >>> 0) % shell.packs;
}

async function word(env, lemma, form, origin) {
	const key = lemma
		.trim()
		.toLowerCase()
		.replace(/[‐‑]/g, '-');
	const response = await asset(env, `w/${shard(key)}`);
	if (!response.ok) throw new Error(`pack: HTTP ${response.status}`);
	const pack = new Uint8Array(await response.arrayBuffer());
	const end = pack.indexOf(10);
	const index = JSON.parse(new TextDecoder().decode(pack.subarray(0, end)));
	if (!Object.hasOwn(index, key)) return redirect(`/s?q=${encodeURIComponent(lemma)}`);
	const [at, size] = index[key];
	const body = new Blob([pack.subarray(end + 1 + at, end + 1 + at + size)]).stream().pipeThrough(new DecompressionStream('gzip'));
	const slots = (await new Response(body).text()).split('\0');
	let edge = DAY;
	if (form) {
		const note = await searched(env, slots[1].slice(0, slots[1].lastIndexOf(' – ')), form, origin);
		if (note === undefined) edge = 60;
		slots[3] = slots[3].replace('<a href="/esimerkit?q=', () => `${note ?? ''}<a href="/esimerkit?q=`);
	}
	return page(
		shell.word.reduce((html, part, i) => html + slots[i - 1] + part),
		edge
	);
}

async function searched(env, lemma, form, origin) {
	try {
		const response = await engine(env, new Request(`${origin}/api/form/${encodeURIComponent(lemma)}/${encodeURIComponent(form)}`));
		return response.ok ? await response.text() : '';
	} catch (error) {
		console.error(error);
	}
}

async function home(env) {
	daily ??= await (await asset(env, 'daily')).json();
	const now = Math.floor(Date.now() / 1000);
	const day = Math.floor(now / DAY) - shell.day;
	const left = DAY - (now % DAY);
	const response = page(shell.home.join(daily[day % daily.length]), Math.min(left, 3600));
	response.headers.set('ETag', `W/"${shell.version}-${day}"`);
	return response;
}

async function file(env, name, origin) {
	const response = await asset(env, `page/${name}`);
	if (!response.ok) return missing();
	if (/\.(xml|txt)$/.test(name)) {
		const text = (await response.text()).replaceAll('https://site.invalid', origin);
		const type = name.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/xml';
		return new Response(text, { headers: { ...headers(type, 0, 0), 'Cache-Control': 'private, max-age=3600' } });
	}
	return page(response.body);
}

async function engine(env, request) {
	const response = await env.ENGINE.fetch(request);
	if (response.status >= 500) throw new Error(`engine: HTTP ${response.status}`);
	return response;
}

async function ask(env, request) {
	const again = request.clone();
	const response = await engine(env, request).catch((error) => {
		console.error(error);
		return engine(env, again);
	});
	const out = new Response(response.body, response);
	const edge = out.headers.get('Cloudflare-CDN-Cache-Control')?.match(/max-age=(\d+)/)?.[1];
	out.headers.delete('Cloudflare-CDN-Cache-Control');
	if (edge) out.headers.set('Cache-Control', `${out.headers.get('Cache-Control')}, s-maxage=${edge}`);
	return out;
}

function failed(request, error) {
	console.error(error);
	const html = !new URL(request.url).pathname.startsWith('/api/');
	return new Response(html ? shell.missing.replace(/<main([^>]*)>.*<\/main>/s, '<main$1><h1>Haku ei juuri nyt toimi</h1><p>Yritä hetken päästä uudestaan.</p></main>') : 'unavailable', {
		status: 503,
		headers: { 'Content-Type': html ? 'text/html; charset=utf-8' : 'text/plain', 'Cache-Control': 'no-store', 'Retry-After': '5' }
	});
}

async function route(request, env) {
	const url = new URL(request.url);
	const path = url.pathname;
	if (path.startsWith('/api/')) return path.startsWith('/api/form/') ? missing() : ask(env, request);
	if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
	if (path === '/') return home(env);
	if (path.startsWith('/w/') && path.length > 3 && !path.slice(3).includes('/')) {
		let lemma;
		try {
			lemma = decodeURIComponent(path.slice(3));
		} catch {
			return missing();
		}
		return word(env, lemma, url.searchParams.get('muoto'), url.origin);
	}
	if (path === '/s') return ask(env, request);
	if (path === '/esimerkit') return url.search ? ask(env, request) : file(env, 'esimerkit', url.origin);
	if (Object.hasOwn(pages, path)) return file(env, pages[path], url.origin);
	if (/^\/sitemap\/\d+\.xml$/.test(path)) return file(env, path.slice(1).replace('/', '-'), url.origin);
	if (/[^/]\/+$/.test(path) && !path.startsWith('//')) return redirect(path.replace(/\/+$/, '') + url.search, 301);
	return missing();
}

function warm(env, ctx, origin) {
	if (Date.now() - warmed < WARM) return;
	warmed = Date.now();
	ctx.waitUntil(env.ENGINE.fetch(`${origin}/warm`).catch(console.error));
}

export default {
	async fetch(request, env, ctx) {
		try {
			const response = await route(request, env);
			warm(env, ctx, new URL(request.url).origin);
			const etag = response.headers.get('ETag');
			if (etag && request.headers.get('If-None-Match')?.includes(etag)) {
				response.body?.cancel();
				return new Response(null, { status: 304, headers: response.headers });
			}
			return response;
		} catch (error) {
			return failed(request, error);
		}
	}
};
