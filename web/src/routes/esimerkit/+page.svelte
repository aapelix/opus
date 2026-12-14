<script lang="ts">
	import { goto } from '$app/navigation';
	import { wordUrl } from '#lib/api.js';
	import Hl from '#lib/Hl.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const r = $derived(data.res);
	const sorts = [
		['lahde', 'lähteen mukaan'],
		['aakkoset', 'aakkosjärjestys'],
		['lyhyin', 'lyhyin ensin'],
		['pisin', 'pisin ensin'],
		['uusin', 'uusin ensin'],
		['vanhin', 'vanhin ensin']
	] as const;
	const number = new Intl.NumberFormat('fi');

	function href(kind: string, page: number, q = r.query, sort = r.sort) {
		const p = new URLSearchParams();
		if (q) p.set('q', q);
		if (kind) p.set('lahde', kind);
		if (sort !== 'lahde') p.set('jarj', sort);
		if (page > 1) p.set('sivu', String(page));
		const s = p.toString();
		return s ? `/esimerkit?${s}` : '/esimerkit';
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		const f = new FormData(event.currentTarget as HTMLFormElement);
		goto(href(r.kind, 1, String(f.get('q') ?? '').trim(), String(f.get('jarj') ?? 'lahde')));
	}
</script>

<svelte:head><title>{r.query ? `${r.query} – esimerkit` : 'Esimerkit ja sanonnat'} – aaropus</title></svelte:head>

<section>
	<h1>Esimerkit ja sanonnat</h1>
	<form action="/esimerkit" method="get" role="search" onsubmit={submit} class="bar">
		<label for="browse-q" class="sr-only">Hae esimerkeistä</label>
		<input id="browse-q" type="search" name="q" value={r.query} placeholder="Hae esimerkeistä" autocomplete="off" enterkeyhint="search" />
		<label for="browse-sort" class="sr-only">Järjestys</label>
		<select id="browse-sort" name="jarj" value={r.sort} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
			{#each sorts as [value, label] (value)}<option {value}>{label}</option>{/each}
		</select>
		<button type="submit">Hae</button>
	</form>
	<p class="hint">Sana löytyy kaikissa taivutusmuodoissaan. Tarkka haku <code>"pitkin matkaa"</code>, sanan alku <code>kala*</code></p>
	<nav aria-label="Lähde" class="pills">
		{#each r.tabs as t (t.kind)}
			<a href={href(t.kind, 1)} aria-current={t.kind === r.kind ? 'page' : undefined}>{t.label} <span class="count">{number.format(t.count)}</span></a>
		{/each}
	</nav>
	{#if !r.items.length}
		<p>Ei löytyny mitään.</p>
	{:else}
		<p role="status" class="hint">{number.format(r.total)} tulosta, sivu {number.format(r.page)}/{number.format(r.pages)}</p>
		<ul class="finds">
			{#each r.items as f, i (i)}
				<li data-kind={f.kind}>
					<p class="text"><Hl text={f.text} /></p>
					{#if f.gloss}<p class="gloss">{f.gloss}</p>{:else if f.en}<p class="gloss">englanniksi: <span lang="en">{f.en}</span></p>{/if}
					<p class="by">
						<a href={wordUrl(f.lemma)}>{f.lemma}</a>
						<span>{#if f.url}<a href={f.url}>{f.source}</a>{:else}{f.source || 'Wikisanakirja'}{/if}</span>
						{#if f.original}<span>Alkuperäinen: <i>{f.original}</i></span>{/if}
					</p>
				</li>
			{/each}
		</ul>
	{/if}
	{#if r.pages > 1}
		<nav aria-label="Sivut" class="pager">
			<div>{#if r.page > 1}<a href={href(r.kind, Math.min(r.page - 1, r.pages))} rel="prev">← Edellinen</a>{/if}</div>
			<span>{number.format(r.page)} / {number.format(r.pages)}</span>
			<div>{#if r.page < r.pages}<a href={href(r.kind, r.page + 1)} rel="next">Seuraava →</a>{/if}</div>
		</nav>
	{/if}
</section>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.bar input {
		flex: 1 1 14rem;
		min-width: 0;
	}
	.hint {
		font-size: 0.875rem;
		color: var(--muted);
	}
	.count {
		font-size: 0.8em;
		opacity: 0.6;
		margin-left: 0.25rem;
	}
	.finds li {
		padding-block: 1rem;
		border-bottom: 1px solid var(--line);
	}
	.finds p {
		margin-block: 0.125rem;
	}
	.text {
		font-size: 1.125rem;
	}
	.gloss {
		color: var(--muted);
	}
	.by {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1rem;
		font-size: 0.875rem;
		color: var(--muted);
	}
	.by > a {
		color: var(--fg);
	}
	.pager {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: 1rem;
		margin-top: 2rem;
		white-space: nowrap;
	}
	.pager span {
		color: var(--muted);
		font-size: 0.875rem;
	}
	.pager div:last-child {
		text-align: end;
	}
</style>
