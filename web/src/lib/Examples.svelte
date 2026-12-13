<script lang="ts">
	import Hl from './Hl.svelte';
	import type { Ex } from './types.js';

	let { items, open = 3 }: { items: Ex[]; open?: number } = $props();
</script>

{#snippet one(x: Ex)}
	<blockquote>
		<p><Hl text={x.text} /></p>
		<cite>
			{#if x.url}<a href={x.url}>{x.source}</a>{:else}{x.source}{/if}
			{#if x.original}<span>Alkuperäinen: {x.original}</span>{/if}
		</cite>
	</blockquote>
{/snippet}

{#each items.slice(0, open) as x, i (i)}{@render one(x)}{/each}
{#if items.length > open}
	<details>
		<summary>Lisää esimerkkejä <span>{items.length - open}</span></summary>
		{#each items.slice(open) as x, i (i)}{@render one(x)}{/each}
	</details>
{/if}
