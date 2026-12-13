<script lang="ts">
	import { bold } from './text.js';

	let { text }: { text: string } = $props();
</script>

{#each bold(text) as part, i (i)}{#if part.bold}<b>{part.text}</b>{:else}{part.text}{/if}{/each}
