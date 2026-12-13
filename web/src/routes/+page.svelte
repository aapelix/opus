<script lang="ts">
	import { wordUrl } from '#lib/api.js';
	import Search from '#lib/Search.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>aaropus</title></svelte:head>

<section class="flex flex-col items-center justify-center h-[60vh]">
	<img src="/otter.png" alt="" draggable="false" class="" style="image-rendering: pixelated;" />
	<Search />
</section>

{#if data.daily}
	<aside aria-labelledby="daily-title" class="flex flex-col items-center mt-10">
	    <div>
			<h2 id="daily-title" class="text-sm text-(--muted) mb-1">Päivän sanonta</h2>
			<p class="text-xl font-bold">{data.daily.phrase}</p>
			<p>{data.daily.gloss || data.daily.source}</p>
			<a class="text-blue-400 border-b-2 mt-1" href={wordUrl(data.daily.lemma)}>{data.daily.lemma}</a>
		</div>
	</aside>
{/if}
