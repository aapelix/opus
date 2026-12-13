<script lang="ts">
	import { page } from '$app/state';
	import Search from '#lib/Search.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const home = $derived(page.url.pathname === '/');
	const at = (path: string) => (page.url.pathname.startsWith(path) ? 'page' : undefined);

	function key(event: KeyboardEvent) {
		if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
		if ((event.target as Element).closest('input, textarea, select, [contenteditable]')) return;
		const input = document.getElementById('search') as HTMLInputElement | null;
		if (!input) return;
		event.preventDefault();
		input.focus();
		input.select();
	}
</script>

<svelte:window onkeydown={key} />

<a href="#main">Siirry sisältöön</a>
<header>
	{#if !home}
		<a href="/" aria-label="aaropus, etusivu">aaropus</a>
		<Search q={page.url.pathname === '/s' ? (page.url.searchParams.get('q') ?? '') : ''} />
	{/if}
	<nav aria-label="Päävalikko">
		<a href="/esimerkit" aria-current={at('/esimerkit')}>Esimerkit</a>
		<a href="/tyhmennys" aria-current={at('/tyhmennys')}>Tyhmennys</a>
		<a href="/tietoa" aria-current={at('/tietoa')}>Tietoa</a>
	</nav>
</header>
<main id="main" tabindex="-1">
	{@render children()}
</main>
