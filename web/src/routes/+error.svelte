<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>Ou nou – aaropus</title></svelte:head>

{#if page.status === 404}
	<h1>Tätä sivua ei ole</h1>
	<p>Osoite lienee vanha tai kirjoitettu väärin. Hae sanaa ylhäältä tai palaa <a href="/">etusivulle</a>.</p>
{:else}
	<h1>Jotain on nyt pielessä</h1>
	<p>Yritä hetken päästä uudestaan.</p>
{/if}
