<script lang="ts">
	import InflTable from './InflTable.svelte';
	import type { Panel } from './types.js';

	let { panels }: { panels: Panel[] } = $props();
	let current = $state(0);
	const id = Math.random().toString(36).slice(2, 8);

	function key(event: KeyboardEvent) {
		const n = panels.length;
		const to = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: n - 1 }[event.key];
		if (to === undefined) return;
		event.preventDefault();
		current = (to + n) % n;
		document.getElementById(`tab-${id}-${current}`)?.focus();
	}
</script>

{#if panels.length > 1}
	<div role="tablist" aria-label="Taivutusmuodot" tabindex="-1" onkeydown={key} class="pills">
		{#each panels as p, i (i)}
			<button
				id="tab-{id}-{i}"
				type="button"
				role="tab"
				aria-selected={current === i}
				aria-controls="panel-{id}-{i}"
				tabindex={current === i ? 0 : -1}
				onclick={() => (current = i)}>{p.label}</button
			>
		{/each}
	</div>
{/if}
{#each panels as p, i (i)}
	<div
		id="panel-{id}-{i}"
		role="tabpanel"
		aria-labelledby={panels.length > 1 ? `tab-${id}-${i}` : undefined}
		aria-label={panels.length > 1 ? undefined : p.label}
		hidden={current !== i}
	>
		{#if panels.length > 1}<h4 class="sr-only">{p.label}</h4>{/if}
		{#each p.tables as t, j (j)}<InflTable table={t} caption={p.tables.length > 1} />{/each}
	</div>
{/each}

<style>
	[role='tab'] {
		padding: 0.125rem 0.875rem;
	}
	[role='tab'][aria-selected='true'] {
		background: var(--fg);
		color: var(--bg);
	}
</style>
