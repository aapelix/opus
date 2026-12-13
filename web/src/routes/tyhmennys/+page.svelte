<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '#lib/api.js';
	import { copy, saveText, savedText } from '#lib/text.js';
	import type { Piece } from '#lib/types.js';
	import WriteHead from '#lib/WriteHead.svelte';

	type Shown = Piece & { at: number };

	const FEW = 3;
	let text = $state('');
	let pieces: Shown[] = $state([]);
	let status = $state('');
	let last = new Map<string, number>();
	let told = new Set<string>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let ctrl: AbortController | undefined;

	const shown = (p: Shown) => p.options[p.at]?.text ?? p.text;

	function roll(p: Shown): [string, number] | undefined {
		const key = p.text && p.text.toLowerCase().replace(/p[aä]$/, '');
		const before = key ? last.get(key) : undefined;
		const ways = p.options.map((o, i) => ({ at: i, weight: o.weight }));
		if (key && before !== undefined && ways.length < FEW) ways.push({ at: ways.length, weight: 1 });
		const others = ways.filter((w) => w.at !== before && !(p.text === '' && told.has(p.options[w.at]?.text ?? '')));
		let left = Math.random() * others.reduce((sum, w) => sum + w.weight, 0);
		p.at = (others.find((w) => (left -= w.weight) < 0) ?? others[0] ?? ways[0])?.at ?? 0;
		return key ? [key, p.at] : undefined;
	}

	function change(wait: number) {
		clearTimeout(timer);
		ctrl?.abort();
		if (!text.trim()) {
			pieces = [];
			status = '';
			return;
		}
		timer = setTimeout(async () => {
			const c = (ctrl = new AbortController());
			try {
				const got: Shown[] = (await api.funny({ text, seed: Math.floor(Math.random() * 2 ** 32) }, c.signal)).map(
					(p) => ({ ...p, at: 0 })
				);
				status = got.some((p) => p.options.length) ? '' : 'Tästä ei keksitty mitään.';
				const now: [string, number][] = [];
				for (const p of got) {
					if (!p.options.length) continue;
					const r = roll(p);
					if (r) now.push(r);
				}
				last = new Map(now);
				told = new Set(
					got
						.filter((p) => p.options.length && !p.text)
						.map(shown)
						.concat([...told].slice(0, 20))
				);
				pieces = got;
			} catch (error) {
				if ((error as Error).name === 'AbortError') return;
				status = 'Muunnos ei onnistunut.';
				console.error('Could not rewrite the text.', error);
			}
		}, wait);
	}

	function next(p: Shown) {
		p.at = (p.at + 1) % (p.options.length + 1);
	}

	async function copyOut() {
		status = (await copy(pieces.map((p) => (p.options.length ? shown(p) : p.text)).join(''))) ? 'Kopioitu.' : 'Kopiointi ei onnistunut.';
	}

	onMount(() => {
		text = savedText();
		change(0);
		return () => {
			clearTimeout(timer);
			ctrl?.abort();
		};
	});
</script>

<svelte:head><title>Tyhmennys – aaropus</title></svelte:head>

<section>
	<WriteHead manual={false} />
	<p>Kirjoita tai liitä teksti, niin sanat vaihtuvat. Klikkaa vaihtunutta sanaa, niin saat seuraavan vaihtoehdon.</p>
	<label for="write-text">Teksti</label>
	<textarea
		id="write-text"
		lang="fi"
		maxlength="10000"
		spellcheck="false"
		placeholder="Kirjoita tai liitä teksti tähän…"
		bind:value={text}
		oninput={() => {
			saveText(text);
			change(300);
		}}
	></textarea>
	<div lang="fi" role="region" aria-label="Uusi teksti" aria-live="polite">
		{#if !pieces.length}
			<span>Uusi teksti tulee tähän.</span>
		{:else}
			{#each pieces as p, i (i)}{#if !p.options.length}{p.text}{:else}<span
						role="button"
						tabindex="0"
						title={p.text ? `Alun perin: ${p.text}` : 'Lisätty'}
						data-original={p.at === p.options.length || undefined}
						onclick={() => next(p)}
						onkeydown={(e) => {
							if (e.key !== 'Enter' && e.key !== ' ') return;
							e.preventDefault();
							next(p);
						}}>{shown(p) || '＋'}</span
					>{/if}{/each}
		{/if}
	</div>
	<p role="status">{status}</p>
	<button type="button" onclick={() => change(0)}>Arvo uudestaan</button>
	<button type="button" onclick={copyOut}>Kopioi</button>
</section>
