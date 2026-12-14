<script lang="ts">
	import { wordUrl } from '#lib/api.js';
	import Examples from '#lib/Examples.svelte';
	import Hl from '#lib/Hl.svelte';
	import Origin from '#lib/Origin.svelte';
	import Parts from '#lib/Parts.svelte';
	import Tabs from '#lib/Tabs.svelte';
	import type { Idiom, IdiomEx, Wikt } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const w = $derived(data.word);
	const cc = 'https://creativecommons.org/licenses/by/4.0/deed.fi';
	const wiki = (x: Wikt) => encodeURIComponent(x.word);
	const FEW = 8;
</script>

{#snippet quote(ex: IdiomEx)}
	<blockquote>
		<p><Hl text={ex.text} /></p>
		{#if ex.source}<cite>{ex.source}</cite>{/if}
	</blockquote>
{/snippet}

{#snippet idiom(i: Idiom)}
	<li>
		<p class="phrase">{i.phrase}</p>
		{#if i.gloss}<p class="gloss">{i.gloss}</p>{:else if i.en}<p class="gloss">englanniksi: <span lang="en">{i.en}</span></p>{/if}
		{#each i.examples as ex, m (m)}{@render quote(ex)}{/each}
	</li>
{/snippet}

<svelte:head><title>{w.lemma} – aaropus</title></svelte:head>

<article>
	<header class="top">
		<h1>{w.lemma}</h1>
		<p class="meta">
			{#if w.syllables}<span><span class="sr-only">Tavutus: </span>{w.syllables}</span>{/if}
			{#if w.form}<span>haettu muoto <b>{w.form}</b></span>{/if}
			<a href="/esimerkit?q={encodeURIComponent(w.lemma)}">Kaikki esimerkit</a>
		</p>
	</header>

	{#if w.parts.length}<Parts parts={w.parts} />{/if}

	{#each w.entries as e, ei (ei)}
		<section>
			<h2>{e.pos || 'sana'}{#if e.types}<small> taivutus {e.types}</small>{/if}</h2>
			{#if e.labels.length || e.source}
				<p>
					{#each e.labels as l (l)}<span class="chip">{l}</span>{' '}{/each}
					{#if e.source}<span class="chip">hakusana <a href={e.source.url}>{e.source.name}</a></span>{/if}
				</p>
			{/if}
			{#if !e.wikt.length && !w.parts.length}<p>Ei vielä määritelmää.</p>{/if}

			{#each e.wikt as x, xi (xi)}
				<ol>
					{#each x.senses as s, si (si)}
						{#if s.kind === 'def'}
							<li data-sub={s.sub || undefined}>
								<p>
									{#each s.register as r (r)}<span class="chip">{r}</span>{' '}{/each}
									{#if s.figurative}<span class="chip">kuvaannollinen{#if s.note}: {s.note}{/if}</span>{' '}{/if}
									{#if s.scope}<span class="chip">{s.scope}</span>{' '}{/if}
									{#each s.domain as d (d)}<span class="chip">{d}</span>{' '}{/each}
									{s.text}
								</p>
								{#each s.examples as ex, k (k)}{@render quote({ text: ex.text, source: ex.source || null })}{/each}
								{#if s.corpus}<Examples items={s.corpus} />{/if}
							</li>
						{:else if s.kind === 'deriv'}
							<li><p>{s.tpl ?? ''}: <a href={wordUrl(s.base ?? '')}>{s.base ?? ''}</a></p></li>
						{/if}
					{/each}
				</ol>

				{#if x.idioms.length}
					<h3>Sanontoja</h3>
					<ul class="idioms">
						{#each x.idioms.slice(0, FEW) as i, k (k)}{@render idiom(i)}{/each}
					</ul>
					{#if x.idioms.length > FEW}
						<details>
							<summary>Lisää sanontoja <span>{x.idioms.length - FEW}</span></summary>
							<ul class="idioms">
								{#each x.idioms.slice(FEW) as i, k (k)}{@render idiom(i)}{/each}
							</ul>
						</details>
					{/if}
				{/if}

				{#if x.quotes?.length}
					<h3>Lainauksia</h3>
					{#each x.quotes as ex, m (m)}{@render quote(ex)}{/each}
				{/if}

				{#if x.related.length}
					<h3>Samaan aihepiiriin</h3>
					<dl class="words">
						{#each x.related as [label, words], k (k)}
							<div>
								<dt>{label}</dt>
								<dd>{#each words as r (r)}<a href={wordUrl(r)}>{r}</a>{' '}{/each}</dd>
							</div>
						{/each}
					</dl>
				{/if}

				<p class="source">
					{#if x.source === 'sms'}
						Lähde: <a href="https://kaino.kotus.fi/sms/">Suomen murteiden sanakirja</a>: {x.word}, Kotimaisten kielten
						keskus, <a href={cc}>CC BY 4.0</a> (lyhennetty)
					{:else if x.source === 'vks'}
						Lähde: <a href="https://kaino.kotus.fi/vks/">Vanhan kirjasuomen sanakirja</a>: {x.word}, Kotimaisten kielten
						keskus, <a href={cc}>CC BY 4.0</a> (lyhennetty)
					{:else}
						Lähde: <a href="https://fi.wiktionary.org/wiki/{wiki(x)}">Wikisanakirja: {x.word}</a>
						(<a href="https://fi.wiktionary.org/w/index.php?title={wiki(x)}&action=history">tekijät</a>),
						<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fi">CC BY-SA 4.0</a>
					{/if}
				</p>
			{/each}

			{#if ei === w.entries.length - 1 && w.corpus.length}
				<h3>Muita esimerkkejä</h3>
				<Examples items={w.corpus} />
			{/if}

			<h3>Taivutus</h3>
			{#if e.panels.length}<Tabs panels={e.panels} />{:else}<p>Taivutustaulukkoa ei ole vielä.</p>{/if}
		</section>
	{/each}

	{#if w.origins.length}<Origin origins={w.origins} lemma={w.lemma} />{/if}

	{#if w.rhymes.length}
		<section id="riimit">
			<h2>Riimit</h2>
			<dl class="words">
				{#each w.rhymes as g (g.syllables)}
					<div>
						<dt>{g.syllables} {g.syllables === 1 ? 'tavu' : 'tavua'}</dt>
						<dd>
							{#each g.words.slice(0, 24) as r, k (k)}<a href={wordUrl(r)}>{r}</a>{' '}{/each}
							{#if g.words.length > 24}
								<details>
									<summary>Lisää riimejä <span>{g.words.length - 24}</span></summary>
									{#each g.words.slice(24) as r, k (k)}<a href={wordUrl(r)}>{r}</a>{' '}{/each}
								</details>
							{/if}
						</dd>
					</div>
				{/each}
			</dl>
		</section>
	{/if}
</article>

<style>
	.top h1 {
		font-size: clamp(2.25rem, 11vw, 3.5rem);
		margin-bottom: 0.25rem;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
		color: var(--muted);
	}
	li[data-sub] {
		margin-left: 1.5rem;
		list-style-type: lower-alpha;
	}
	.idioms {
		margin-block: 0.5rem;
	}
	.idioms > li {
		padding-block: 0.875rem;
		border-bottom: 1px solid var(--line);
	}
	.idioms > li:first-child {
		padding-top: 0.25rem;
	}
	.idioms > li:last-child {
		border-bottom: none;
	}
	.idioms .phrase {
		margin: 0;
		font-weight: 700;
		font-size: 1.0625rem;
		line-height: 1.4;
	}
	.idioms .gloss {
		margin: 0.25rem 0 0;
		color: var(--muted);
	}
	.idioms blockquote {
		margin-block: 0.5rem 0;
	}
	details .idioms > li:first-child {
		padding-top: 0.875rem;
	}
	h2 small {
		margin-left: 0.5rem;
	}
	.words dt {
		font-weight: 400;
		font-size: 0.875rem;
		color: var(--muted);
	}
	.words dd {
		display: flex;
		flex-wrap: wrap;
		gap: 0.125rem 0.75rem;
	}
	.words a {
		text-decoration-color: transparent;
	}
	@media (hover: hover) {
		.words a:hover {
			text-decoration-color: currentColor;
		}
	}
	.words details {
		flex-basis: 100%;
	}
	.words details[open] summary {
		margin-bottom: 0.25rem;
	}
	.source {
		font-size: 0.8rem;
		color: var(--muted);
		margin-top: 1rem;
	}
	article > :global(section + section) {
		border-top: 2px solid var(--line);
		margin-top: 3rem;
	}
</style>
