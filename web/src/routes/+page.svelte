<script lang="ts">
	import { wordUrl } from '#lib/api.js';
	import Search from '#lib/Search.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type Line = (string | { word: string; label?: string })[];
	const lines: Line[] = [
		['Pinnan ymmärtää vain se, joka pohjassa on käynyt. ', { word: 'sukeltaa', label: 'Sukeltaa' }, ' täytyy sinun.'],
		['Märkä olen, siis olen.'],
		['Kahdesti samaan ', { word: 'joki', label: 'jokeen' }, ' astua et voi. Uida kyllä voit.'],
		['Taipuu ', { word: 'kaisla' }, ', katkea se ei. Kaisla minä en ole. Siksi sukellan.'],
		['Hiljaa ui ', { word: 'hauki' }, '. Kovaa ajattelee.'],
		['Kuuta järvestä kalastin. Märkä olin minä, ', { word: 'kuu' }, ' ei.'],
		['Mitä on hattu ilman päätä? Musta ', { word: 'tyhjyys' }, ', joka odottaa.'],
		['Kalaa sinä etsit. Kala sinua etsi ei. Siinäpä on ero.'],
		['Ei rantaan ', { word: 'laituri' }, ' pääty. Laiturista ranta alkaa.'],
		['Pyöreä on ', { word: 'pulla' }, ', koska pyöreä on elämä.'],
		['Nähdä ', { word: 'löyly', label: 'löylyä' }, ' et voi, vain tuntea. Niin myös minut.'],
		['Ken aamulla ', { word: 'kuikka', label: 'kuikkii' }, ', se illalla kaislii.'],
		['Kysyy ', { word: 'hölmö' }, '. Sukeltaa viisas. Molempia saukko tekee.'],
		['Järvi muistaa kalan. Järveä kala muista ei. Surullista se on. Ja kaunista.'],
		['Ei ', { word: 'kivi' }, ' kiirehdi, silti rannalle päätyy. Kiirehtiä sinunkaan ei tarvitse.'],
		['Syvällä ', { word: 'ahven' }, ' pinnasta uneksii, pinnalla saukko pohjasta. Tyytyväinen kukaan ei ole.']
	];
	let deck: number[] = [];
	let said: Line | null = $state(null);

	function speak() {
		if (!deck.length) deck = lines.map((_, k) => k).sort(() => Math.random() - 0.5);
		said = lines[deck.pop() ?? 0] ?? null;
	}
</script>

<svelte:head><title>aaropus</title></svelte:head>

<section>
	<h1>aaropus</h1>
	<p>Emmää tiiä tässä vois varmaan lukee jotain järkevää</p>
	<Search />
	<p>
		<span>Kokeile</span>
		{#each ['sisu', 'kuusi', 'hirvittää', 'kaamos', 'löyly', 'juosta'] as w (w)}
			<a href={wordUrl(w)}>{w}</a>{' '}
		{/each}
	</p>
	<div>
		<button type="button" aria-label="Saukko" onclick={speak}>
			<img src="/otter.png" alt="" width="165" height="238" draggable="false" />
		</button>
		<p role="status">
			{#if said}{#each said as part, i (i)}{#if typeof part === 'string'}{part}{:else}<a href={wordUrl(part.word)}
							>{part.label ?? part.word}</a
						>{/if}{/each}{:else}Älä mua töki{/if}
		</p>
	</div>
</section>

{#if data.daily}
	<aside aria-labelledby="daily-title">
		<h2 id="daily-title">Päivän sanonta</h2>
		<p>{data.daily.phrase}</p>
		<p>{data.daily.gloss || data.daily.source}</p>
		<a href={wordUrl(data.daily.lemma)}>{data.daily.lemma}</a>
	</aside>
{/if}
