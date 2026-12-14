<script lang="ts">
	import { wordUrl } from './api.js';
	import type { PartView } from './types.js';

	let { parts }: { parts: PartView[] } = $props();
</script>

<section>
	<h2>Yhdyssana</h2>
	<p class="sum">
		{#each parts as p, i (i)}{#if i > 0}<span class="plus"> + </span>{/if}<span>{p.surface}</span>{/each}
	</p>
	<dl>
		{#each parts as p, i (i)}
			<div>
				<dt><a href={wordUrl(p.lemma)}>{p.lemma}</a></dt>
				<dd>{p.def ?? 'ei vielä määritelmää'}</dd>
			</div>
		{/each}
	</dl>
</section>

<style>
	.sum {
		font-size: 1.25rem;
		overflow-wrap: anywhere;
	}
	.plus {
		color: var(--muted);
	}
	dd {
		color: var(--muted);
	}
</style>
