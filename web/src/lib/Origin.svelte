<script lang="ts">
	import { wordUrl } from './api.js';
	import type { Cognate, Origin, Span } from './types.js';

	let { origins, lemma }: { origins: Origin[]; lemma: string } = $props();
	const cc = 'https://creativecommons.org/licenses/by/4.0/deed.fi';
	const layers = ['itämerensuomi', 'saame', 'mordva, mari', 'permiläiset', 'ugrilaiset', 'samojedi'];
	const depthName = [
		'Itämerensuomalainen sana',
		'Suomalais-saamelainen sana',
		'Suomalais-volgalainen sana',
		'Suomalais-permiläinen sana',
		'Suomalais-ugrilainen sana',
		'Uralilainen sana, suomen vanhimpia'
	];
	const FEW = 6;
</script>

{#snippet text(sp: Span[])}{#each sp as s, i (i)}{#if s.k === 'lang'}<span class="lang" title={s.title}>{s.t}</span>{:else if s.k === 'word'}<i>{s.t}</i>{:else if s.k === 'gloss'}{#if s.title}<abbr title={s.title}>{s.t}</abbr>{:else}’{s.t}’{/if}{:else if s.title}<abbr title={s.title}>{s.t}</abbr>{:else}{s.t}{/if}{/each}{/snippet}

{#snippet cog(c: Cognate)}<span class="cog"><span class="lang" title={c.full}>{c.lang}{#if c.doubt}?{/if}</span>{' '}{#each c.words as w, i (i)}{#if i > 0}{', '}{/if}<i>{w.w}</i>{#if w.g}{' '}<span class="g">’{w.g}’</span>{/if}{/each}</span>{/snippet}

{#snippet cogs(list: Cognate[])}
	{@const cut = list.length > FEW + 2 ? FEW : list.length}
	<span class="row">{#each list.slice(0, cut) as c, i (i)}{@render cog(c)}{/each}</span>
	{#if cut < list.length}
		<details>
			<summary>Lisää <span>{list.length - cut}</span></summary>
			<span class="row">{#each list.slice(cut) as c, i (i)}{@render cog(c)}{/each}</span>
		</details>
	{/if}
{/snippet}

<section id="alkupera">
	<h2>Alkuperä</h2>
	{#each origins as o, oi (oi)}
		{@const a = o.article}
		<div class="origin">
			{#if origins.length > 1 || o.via}
				<h3>
					{#if o.via}<span class="via">sanasta</span> <a href={wordUrl(o.via)}>{o.via}</a>{:else}{a.head}{/if}{#if a.hom && origins.length > 1}<sup>{a.hom}</sup>{/if}
					{#if o.gloss && !o.via}<small>{o.gloss}</small>{/if}
				</h3>
			{/if}
			{#if a.kind || a.book === 'SSES'}
				<p>
					{#if a.kind}<span class="chip">{a.kind}{#if a.doubt}?{/if}</span>{' '}{/if}
					{#if a.book === 'SSES'}<span class="chip">slangi</span>{/if}
				</p>
			{/if}

			<dl>
				{#if a.depth >= 0}
					<div>
						<dt>Sukukielissä</dt>
						<dd>
							<span class="layers" aria-hidden="true">
								{#each layers as l, i (l)}<span class:on={i <= a.depth}>{l}</span>{/each}
							</span>
							<span class="caption">{depthName[a.depth]}{#if a.doubt}, epävarma{/if}</span>
						</dd>
					</div>
				{/if}
				{#if a.chain.length}
					<div>
						<dt>Lähtökohta</dt>
						<dd class="row chain">
							{#each a.chain as c, i (i)}{@render cog(c)}<span class="arrow" aria-label="josta">→</span>{/each}<span class="cog"><span class="lang">suomi</span> <i>{a.head}</i></span>
						</dd>
					</div>
				{/if}
				{#if a.first.length}
					<div><dt>Varhaisin tieto</dt><dd>{@render text(a.first)}</dd></div>
				{:else if a.since}
					<div><dt>Käytössä</dt><dd>{a.since}</dd></div>
				{/if}
				{#if a.spread.length}
					<div><dt>Murteissa</dt><dd>{@render text(a.spread)}</dd></div>
				{/if}
				{#if a.derived.length}
					<div>
						<dt>Johdokset</dt>
						<dd class="row">
							{#each a.derived as d, i (i)}
								<span class="cog">
									{#if d.word === lemma}<b>{d.word}</b>{:else}<a href={wordUrl(d.word)}>{d.word}</a>{/if}
									{#if d.first.length}<span class="g">{@render text(d.first)}</span>{:else if d.since}<span class="g">{d.since}</span>{/if}
									{#if d.note.length}<span class="g">{@render text(d.note)}</span>{/if}
								</span>
							{/each}
						</dd>
					</div>
				{/if}
				{#if a.near.length}
					<div><dt>Lähisukukielet</dt><dd>{@render cogs(a.near)}</dd></div>
				{/if}
				{#if a.far.length}
					<div><dt>Kaukaisemmat sukukielet</dt><dd>{@render cogs(a.far)}</dd></div>
				{/if}
			</dl>

			{#each a.story as p, i (i)}<p class="story">{@render text(p)}</p>{/each}
			{#each a.notes as n, i (i)}
				<p class="story"><span class="chip">uudempi tieto{#if n.source}, {n.source}{/if}</span> {@render text(n.text)}</p>
			{/each}

			<p class="source">
				Lähde: <a href={a.url}>Suomen etymologinen sanakirja: {a.head}</a>{#if a.credit}{' '}({a.credit}){/if}, Kotimaisten
				kielten keskus, <a href={cc}>CC BY 4.0</a> (muotoiltu)
			</p>
		</div>
	{/each}
</section>

<style>
	.origin + .origin {
		border-top: 1px solid var(--line);
		margin-top: 1.5rem;
	}
	h3 small {
		margin-left: 0.5rem;
	}
	.via {
		font-weight: 400;
		color: var(--muted);
	}
	dl > div {
		display: grid;
		grid-template-columns: 10rem minmax(0, 1fr);
		gap: 0 1rem;
		margin-block: 0;
		padding-block: 0.5rem;
		border-top: 1px solid var(--line);
	}
	dl > div:last-child {
		border-bottom: 1px solid var(--line);
	}
	dt {
		font-weight: 400;
		font-size: 0.875rem;
		color: var(--muted);
		padding-top: 0.125rem;
	}
	@media (max-width: 40rem) {
		dl > div {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.375rem 1rem;
	}
	.chain {
		gap: 0.375rem 0.5rem;
	}
	.arrow {
		color: var(--muted);
	}
	.cog .lang {
		color: var(--muted);
		font-size: 0.875rem;
	}
	.g {
		color: var(--muted);
		font-size: 0.875rem;
		margin-left: 0.25rem;
	}
	.layers {
		display: flex;
		flex-wrap: wrap;
		gap: 3px;
		max-width: 36rem;
	}
	.layers span {
		flex: 1 1 auto;
		white-space: nowrap;
		text-align: center;
		font-size: 0.7rem;
		padding: 0.125rem 0.25rem;
		border-radius: 0.25rem;
		background: var(--tint);
		color: var(--muted);
	}
	.layers span.on {
		background: var(--fg);
		color: var(--bg);
	}
	.caption {
		display: block;
		margin-top: 0.25rem;
	}
	.story {
		line-height: 1.6;
	}
	abbr[title] {
		text-decoration: underline dotted;
		text-decoration-color: color-mix(in srgb, currentColor 45%, transparent);
		text-underline-offset: 3px;
		cursor: help;
	}
	.source {
		font-size: 0.8rem;
		color: var(--muted);
		margin-top: 1rem;
	}
	details {
		margin-block: 0.25rem 0;
	}
</style>
