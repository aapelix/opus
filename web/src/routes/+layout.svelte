<script lang="ts">
    import "../app.css";

	import { page } from '$app/state';
	import Search from '#lib/Search.svelte';
	import ThemeToggle from '#lib/ThemeToggle.svelte';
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

<!-- {#if !home}
<a href="#main">Siirry sisältöön</a>
{/if} -->
<header class="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-4 sm:flex-nowrap sm:gap-6 sm:px-10 sm:pt-6 min-h-24">
	{#if !home}
		<a href="/" aria-label="aaropus, etusivu" class="shrink-0"><img alt="" src="/logo.png" width="229" height="229" class="h-12 w-auto sm:h-16" /></a>
	{/if}
	<nav aria-label="Päävalikko" class="ml-auto flex gap-4 sm:order-last sm:gap-5">
		<a href="/esimerkit" aria-current={at('/esimerkit')}>Esimerkit</a>
		<a href="/tyhmennys" aria-current={at('/tyhmennys')}>Tyhmennys</a>
		<a href="/tietoa" aria-current={at('/tietoa')}>Tietoa</a>
		<ThemeToggle />
	</nav>
	{#if !home}
		<div class="min-w-0 basis-full sm:flex-1 sm:basis-auto">
			<Search q={page.url.pathname === '/s' ? (page.url.searchParams.get('q') ?? '') : ''} />
		</div>
	{/if}
</header>
<main id="main" tabindex="-1" class={home ? undefined : 'page mx-auto max-w-3xl px-6 pt-6 pb-24 outline-none sm:pt-8'}>
	{@render children()}
</main>

<style>
	nav {
		align-items: center;
		white-space: nowrap;
	}

	nav a {
		position: relative;
	}

	nav a::after {
		content: '';
		position: absolute;
		inset-inline: 0;
		bottom: -0.25rem;
		height: 3px;
		background: currentColor;
		transform: scaleX(0);
		transform-origin: right;
		transition: transform 250ms cubic-bezier(0.23, 1, 0.32, 1);
	}

	@media (hover: hover) {
		nav a:hover::after {
			transform: scaleX(1);
			transform-origin: left;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		nav a::after {
			transition: none;
		}
	}
</style>
