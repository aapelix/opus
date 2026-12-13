<script lang="ts">
	import { wordUrl } from '#lib/api.js';
	import Parts from '#lib/Parts.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const r = $derived(data.res);
	const title = $derived(r.q || 'Haku');
</script>

<svelte:head><title>{title} – aaropus</title></svelte:head>

<section aria-labelledby="results-title">
	<h1 id="results-title">{title}</h1>
	{#if r.note}
		<p role="status">{r.note}{#if !r.hits.length}{' '}Tarkista kirjoitusasu tai kokeile lyhyempää hakua.{/if}</p>
	{/if}
	{#if r.parts.length}<Parts parts={r.parts} />{/if}
	{#if r.hits.length}
		<ul aria-label="Hakutulokset">
			{#each r.hits as h, i (i)}
				<li>
					<a href={wordUrl(h.lemma)}>
						<b>{h.lemma}</b>
						{#if h.form !== h.lemma}<span>muoto {h.form}</span>{/if}
						{#if h.pos}<span>{h.pos}</span>{/if}
					</a>
					{#if h.def}<p>{h.def}</p>{/if}
				</li>
			{/each}
		</ul>
	{:else if !r.q}
		<p>Haes ny jotai ees.</p>
	{:else if !r.note && !r.parts.length}
		<p>Ei löytyny mitään.</p>
	{/if}
</section>
