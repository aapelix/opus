<script lang="ts">
	import { wordUrl } from '#lib/api.js';
	import Search from '#lib/Search.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>aaropus</title></svelte:head>

<section class="flex min-h-[60svh] flex-col items-center justify-center px-6 pt-4">
	<img
		src="/otter.png"
		alt=""
		width="330"
		height="475"
		draggable="false"
		class="h-auto max-h-[min(475px,45svh)] w-auto select-none mb-2"
		style="image-rendering: pixelated;"
	/>
	<div class="w-full max-w-md">
		<Search />
	</div>
</section>

{#if data.daily}
	<aside aria-labelledby="daily-title" class="mx-auto mt-10 w-full max-w-md px-6 pb-16 sm:px-2">
		<h2 id="daily-title" class="mb-1 text-sm text-(--muted)">Päivän sanonta</h2>
		<p class="text-xl leading-snug font-bold">{data.daily.phrase}</p>
		<p class="mt-1 text-(--muted)">{data.daily.gloss || data.daily.source}</p>
		<a class="daily mt-2 inline-block" href={wordUrl(data.daily.lemma)}>{data.daily.lemma}</a>
	</aside>
{/if}

<style>
	.daily {
		color: var(--accent);
		text-decoration: underline;
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
</style>
