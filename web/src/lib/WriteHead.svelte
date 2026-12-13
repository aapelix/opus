<script lang="ts">
	let { manual }: { manual: boolean } = $props();
</script>

<h1>Tyhmennys</h1>
<nav aria-label="Tapa" class="pills">
	<a href="/tyhmennys" aria-current={manual ? undefined : 'page'}>Automaattinen</a>
	<a href="/tyhmennys/kasin" aria-current={manual ? 'page' : undefined}>Käsin</a>
</nav>
