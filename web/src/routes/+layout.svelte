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
<header class="flex flex-wrap items-center gap-4 px-6 pt-6 sm:flex-nowrap sm:px-10">
	{#if !home}
		<a href="/" aria-label="aaropus, etusivu" class="shrink-0 max-sm:order-first"><img alt="logo" src="/logo.png" class="h-16 w-auto" /></a>
		<Search q={page.url.pathname === '/s' ? (page.url.searchParams.get('q') ?? '') : ''} />
	{/if}
	<nav aria-label="Päävalikko" class="ml-auto flex gap-5 self-start pt-2 max-sm:order-first">
		<a href="/esimerkit" aria-current={at('/esimerkit')}>Esimerkit</a>
		<a href="/tyhmennys" aria-current={at('/tyhmennys')}>Tyhmennys</a>
		<a href="/tietoa" aria-current={at('/tietoa')}>Tietoa</a>
		<ThemeToggle />
	</nav>
</header>
<main id="main" tabindex="-1" class={home ? undefined : 'page mx-auto max-w-3xl px-6 pt-8 pb-24 outline-none'}>
	{@render children()}
</main>

<style>
	nav {
		align-items: center;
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
