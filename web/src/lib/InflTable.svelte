<script lang="ts">
	import type { Table } from './types.js';

	let { table, caption }: { table: Table; caption: boolean } = $props();
	const plain = $derived(table.cols.length === 1 && table.cols[0] === '');
</script>

{#if caption && table.title}<h4>{table.title}</h4>{/if}
<div role="region" aria-label={table.title || 'Taivutusmuodot'}>
	<table>
		{#if !plain}
			<thead>
				<tr>
					<th scope="col"><span class="sr-only">Muoto</span></th>
					{#each table.cols as c, i (i)}<th scope="col">{c}</th>{/each}
				</tr>
			</thead>
		{/if}
		<tbody>
			{#each table.rows as r, i (i)}
				<tr>
					<th scope="row">{r.label}</th>
					{#each r.cells as c, j (j)}<td>{c}</td>{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	div {
		overflow-x: auto;
		margin-block: 0.5rem 1.5rem;
	}
	table {
		border-collapse: collapse;
		min-width: 100%;
	}
	th,
	td {
		text-align: left;
		padding: 0.375rem 1rem 0.375rem 0;
		border-bottom: 1px solid var(--line);
		vertical-align: top;
	}
	th {
		font-weight: 400;
		color: var(--muted);
		white-space: nowrap;
	}
	thead th {
		font-size: 0.875rem;
		border-bottom-width: 2px;
		border-bottom-color: currentColor;
		color: inherit;
	}
</style>
