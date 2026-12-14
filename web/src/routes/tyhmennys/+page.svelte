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

	function keepChance(p: Shown, near: boolean) {
		const top = Math.max(...p.options.map((o) => o.weight));
		return (top >= 10 ? 0.4 : top >= 5 ? 0.5 : 0.75) + (near ? 0.25 : 0);
	}

	function compose(ps: Shown[]): string[] {
		const out = ps.map((p) => (p.options.length ? shown(p) : p.text));
		const at = (i: number) => out[i] ?? '';
		const following = (i: number) => {
			let j = i + 1;
			while (j < out.length && !at(j)) j++;
			return j;
		};
		let trail = '';
		let last = -1;
		ps.forEach((p, i) => {
			if (at(i) || !p.options.length) {
				if (at(i)) {
					trail = (trail + at(i)).slice(-40);
					last = i;
				}
				return;
			}
			let next = following(i);
			if (next >= out.length) return;
			const prev = at(last);
			if ((last < 0 || /\s$/.test(prev)) && at(next).startsWith(' ')) {
				out[next] = at(next).slice(1);
				next = following(next - 1);
			} else if (prev.endsWith(' ') && /^[.,!?;:)]/.test(at(next))) {
				out[last] = prev.slice(0, -1);
			}
			if (next < out.length && (!trail.trim() || /[.!?]["”)]?\s*$/.test(trail))) {
				out[next] = at(next).charAt(0).toUpperCase() + at(next).slice(1);
			}
		});
		return out;
	}

	const view = $derived(compose(pieces));

	function roll(p: Shown, near: boolean): [string, number] | undefined {
		const key = p.text && p.text.toLowerCase().replace(/p[aä]$/, '');
		const before = key ? last.get(key) : undefined;
		if (p.text && before !== p.options.length && Math.random() < keepChance(p, near)) {
			p.at = p.options.length;
			return key ? [key, p.at] : undefined;
		}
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
				let near = false;
				for (const p of got) {
					if (!p.options.length) {
						if (/\S/.test(p.text)) near = false;
						continue;
					}
					const r = roll(p, near && !!p.text);
					if (r) now.push(r);
					if (p.text) near = p.at < p.options.length;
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
		status = (await copy(view.join(''))) ? 'Kopioitu.' : 'Kopiointi ei onnistunut.';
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
	<label for="write-text" class="sr-only">Teksti</label>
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
	<div lang="fi" role="region" aria-label="Uusi teksti" aria-live="polite" class="out">
		{#if !pieces.length}
			<span class="empty">Uusi teksti tulee tähän.</span>
		{:else}
			{#each pieces as p, i (i)}{#if !p.options.length}{view[i]}{:else}<span
						role="button"
						tabindex="0"
						title={p.text ? `Alun perin: ${p.text}` : 'Lisätty'}
						data-original={p.at === p.options.length || undefined}
						onclick={() => next(p)}
						onkeydown={(e) => {
							if (e.key !== 'Enter' && e.key !== ' ') return;
							e.preventDefault();
							next(p);
						}}>{view[i] || '＋'}</span
					>{/if}{/each}
		{/if}
	</div>
	<div class="actions">
		<button type="button" onclick={() => change(0)}>Arvo uudestaan</button>
		<button type="button" onclick={copyOut}>Kopioi</button>
		<p role="status">{status}</p>
	</div>
</section>

<style>
	textarea {
		display: block;
		width: 100%;
		min-height: 9rem;
		resize: vertical;
		margin-top: 1rem;
	}
	.out {
		margin-top: 1rem;
		min-height: 9rem;
		padding: 0.5rem 0.875rem;
		border: 2px dashed var(--line);
		border-radius: 1rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.empty {
		color: var(--muted);
	}
	.out [role='button'] {
		cursor: pointer;
		border-radius: 0.375rem;
		padding-inline: 0.125rem;
		background: var(--mark);
		transition: background-color 150ms ease;
	}
	@media (hover: hover) {
		.out [role='button']:hover {
			background: var(--mark-strong);
		}
	}
	.out [data-original] {
		background: transparent;
		text-decoration: underline dashed color-mix(in srgb, currentColor 35%, transparent);
		text-underline-offset: 3px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
		margin-top: 1rem;
	}
	.actions p {
		margin: 0;
		color: var(--muted);
	}
</style>
