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
					<th scope="col"><span>Muoto</span></th>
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
