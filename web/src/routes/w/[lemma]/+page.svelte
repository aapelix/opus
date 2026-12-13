<script lang="ts">
	import { wordUrl } from '#lib/api.js';
	import Examples from '#lib/Examples.svelte';
	import Hl from '#lib/Hl.svelte';
	import Parts from '#lib/Parts.svelte';
	import Tabs from '#lib/Tabs.svelte';
	import type { Wikt } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const w = $derived(data.word);
	const cc = 'https://creativecommons.org/licenses/by/4.0/deed.fi';
	const wiki = (x: Wikt) => encodeURIComponent(x.word);
</script>

<svelte:head><title>{w.lemma} – aaropus</title></svelte:head>

<article>
	<header>
		<h1>{w.lemma}</h1>
		{#if w.syllables}<p><span>Tavutus: </span>{w.syllables}</p>{/if}
		{#if w.form}<p>haettu muoto <b>{w.form}</b></p>{/if}
		<a href="/esimerkit?q={encodeURIComponent(w.lemma)}">Kaikki esimerkit</a>
	</header>

	{#if w.parts.length}<Parts parts={w.parts} />{/if}

	{#each w.entries as e, ei (ei)}
		<section>
			<h2>{e.pos || 'sana'}{#if e.types}<small> taivutus {e.types}</small>{/if}</h2>
			{#if e.labels.length || e.source}
				<p>
					{#each e.labels as l (l)}<span>{l}</span>{' '}{/each}
					{#if e.source}<span>hakusana <a href={e.source.url}>{e.source.name}</a></span>{/if}
				</p>
			{/if}
			{#if !e.wikt.length && !w.parts.length}<p>Ei vielä määritelmää.</p>{/if}

			{#each e.wikt as x, xi (xi)}
				<ol>
					{#each x.senses as s, si (si)}
						{#if s.kind === 'def'}
							<li data-sub={s.sub || undefined}>
								<p>
									{#each s.register as r (r)}<span>{r}</span>{' '}{/each}
									{#if s.figurative}<span>kuvaannollinen{#if s.note}: {s.note}{/if}</span>{' '}{/if}
									{#if s.scope}<span>{s.scope}</span>{' '}{/if}
									{#each s.domain as d (d)}<span>{d}</span>{' '}{/each}
									{s.text}
								</p>
								{#each s.examples as ex, k (k)}
									<blockquote>
										<p><Hl text={ex.text} /></p>
										{#if ex.source}<cite>{ex.source}</cite>{/if}
									</blockquote>
								{/each}
								{#if s.corpus}<Examples items={s.corpus} />{/if}
							</li>
						{:else if s.kind === 'deriv'}
							<li><p>{s.tpl ?? ''}: <a href={wordUrl(s.base ?? '')}>{s.base ?? ''}</a></p></li>
						{/if}
					{/each}
				</ol>

				{#if x.idioms.length}
					<h3>Sanontoja</h3>
					<ul>
						{#each x.idioms as i, k (k)}
							<li>
								<p>{i.phrase}</p>
								{#if i.gloss}<p>{i.gloss}</p>{:else if i.en}<p>englanniksi: <span lang="en">{i.en}</span></p>{/if}
								{#each i.examples as ex, m (m)}
									<blockquote>
										<p><Hl text={ex.text} /></p>
										{#if ex.source}<cite>{ex.source}</cite>{/if}
									</blockquote>
								{/each}
							</li>
						{/each}
					</ul>
				{/if}

				{#if x.quotes?.length}
					<h3>Lainauksia</h3>
					{#each x.quotes as ex, m (m)}
						<blockquote>
							<p><Hl text={ex.text} /></p>
							{#if ex.source}<cite>{ex.source}</cite>{/if}
						</blockquote>
					{/each}
				{/if}

				{#if x.related.length}
					<h3>Samaan aihepiiriin</h3>
					<dl>
						{#each x.related as [label, words], k (k)}
							<div>
								<dt>{label}</dt>
								<dd>{#each words as r (r)}<a href={wordUrl(r)}>{r}</a>{' '}{/each}</dd>
							</div>
						{/each}
					</dl>
				{/if}

				<p>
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

	{#if w.rhymes.length}
		<section id="riimit">
			<h2>Riimit</h2>
			<dl>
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
