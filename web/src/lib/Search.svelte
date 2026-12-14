<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { api, wordUrl } from './api.js';
	import type { Suggestion } from './types.js';

	let { q = '' }: { q?: string } = $props();
	let value = $state('');
	$effect.pre(() => {
		value = q;
	});
	let items: Suggestion[] = $state([]);
	let active = $state(-1);
	let open = $state(false);
	let hl = $state({ y: 0, h: 0, on: false, snap: true });
	let timer: ReturnType<typeof setTimeout> | undefined;
	let ctrl: AbortController | undefined;
	let field: HTMLInputElement;
	let go: HTMLButtonElement;
	let marker: HTMLDivElement;
	let rows: HTMLLIElement[] = [];

	const ease = 'cubic-bezier(.23, 1, .32, 1)';
	const filled = $derived(value.trim() !== '');

	function play(el: Element, frames: Keyframe[], duration: number, easing = ease) {
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		return el.animate(frames, { duration, easing });
	}

	async function select(i: number) {
		active = i;
		const row = i >= 0 ? rows[i] : undefined;
		if (!row) {
			hl.on = false;
			return;
		}
		const snap = !hl.on;
		hl = { y: row.offsetTop, h: row.offsetHeight, on: true, snap };
		if (!snap) return;
		await tick();
		void marker.offsetHeight;
		hl.snap = false;
	}

	function input() {
		clearTimeout(timer);
		ctrl?.abort();
		select(-1);
		const query = value.trim();
		if (!query) {
			open = false;
			return;
		}
		timer = setTimeout(async () => {
			ctrl = new AbortController();
			try {
				items = await api.suggest(query, ctrl.signal);
				open = items.length > 0;
			} catch (error) {
				if ((error as Error).name !== 'AbortError') console.error('Could not load suggestions.', error);
			}
		}, 120);
	}

	function choose(w: string) {
		open = false;
		field.blur();
		goto(wordUrl(w));
	}

	function key(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			if (open) open = false;
			else if (value) {
				value = '';
				input();
			}
			return;
		}
		if (!open || !items.length) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const n = items.length;
			select(event.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n : active) - 1);
		} else if (event.key === 'Enter' && active >= 0) {
			event.preventDefault();
			const hit = items[active];
			if (hit) choose(hit.w);
		}
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		const query = value.trim();
		if (!query) {
			field.focus();
			play(
				field,
				[
					{ transform: 'translateX(0)' },
					{ transform: 'translateX(-7px)' },
					{ transform: 'translateX(6px)' },
					{ transform: 'translateX(-3px)' },
					{ transform: 'translateX(1px)' },
					{ transform: 'translateX(0)' }
				],
				360,
				'ease-out'
			);
			return;
		}
		open = false;
		field.blur();
		play(go, [{ scale: '0.8' }, { scale: '1' }], 300);
		goto(`/s?q=${encodeURIComponent(query)}`);
	}
</script>

<form action="/s" method="get" role="search" onsubmit={submit} class="relative w-full sm:max-w-md sm:px-2">
	<input
		bind:this={field}
		id="search"
		type="search"
		name="q"
		bind:value
		oninput={input}
		onkeydown={key}
		onfocus={() => (open = filled && items.length > 0)}
		onblur={() => setTimeout(() => (open = false), 150)}
		placeholder="Hae mitäpi huvittaa..."
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		enterkeyhint="search"
		role="combobox"
		aria-expanded={open}
		aria-controls="suggest"
		aria-autocomplete="list"
		aria-activedescendant={active >= 0 ? `suggest-${active}` : undefined}
		class="field w-full bg-(--bg) border-4 rounded-3xl py-3 pl-6 pr-16 text-lg sm:py-4 sm:pl-10 sm:text-xl"
	/>
	<button bind:this={go} type="submit" aria-label="Hae" tabindex={filled ? 0 : -1} class="go" class:on={filled}>
		<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
			<path
				d="M5 12h14M13 6l6 6-6 6"
				fill="none"
				stroke="currentColor"
				stroke-width="3"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
	</button>
	<div class="panel" class:open>
		<div bind:this={marker} class="marker" class:on={hl.on} class:snap={hl.snap} style:translate="0 {hl.y}px" style:height="{hl.h}px"></div>
		<ul id="suggest" role="listbox" aria-label="Ehdotukset" onpointerleave={() => select(-1)}>
			{#each items as s, i (s.w)}
				<li
					bind:this={rows[i]}
					id="suggest-{i}"
					role="option"
					aria-selected={i === active}
					onpointermove={() => i !== active && select(i)}
					onpointerdown={(e) => {
						e.preventDefault();
						choose(s.w);
					}}
				>
					<b>{s.w}</b>{#if s.d}<span>{s.d}</span>{/if}
				</li>
			{/each}
		</ul>
	</div>
</form>

<style>
	form {
		--ease: cubic-bezier(0.23, 1, 0.32, 1);
	}

	.field {
		outline: none;
		transition:
			translate 220ms var(--ease),
			box-shadow 220ms var(--ease);
	}
	.field:focus {
		translate: 0 -3px;
		box-shadow: 0 3px 0 0 currentColor;
	}
	.field::placeholder {
		transition: opacity 200ms ease;
	}
	.field:focus::placeholder {
		opacity: 0.45;
	}
	.field::-webkit-search-cancel-button {
		appearance: none;
	}

	.go {
		position: absolute;
		right: 0.75rem;
		top: 0;
		bottom: 0;
		margin: auto 0;
		width: 2.5rem;
		height: 2.5rem;
		display: grid;
		place-items: center;
		border-radius: 999px;
		background: var(--fg);
		color: var(--bg);
		cursor: pointer;
		opacity: 0;
		scale: 0.5;
		pointer-events: none;
		transition:
			opacity 150ms ease,
			scale 250ms var(--ease),
			translate 220ms var(--ease);
	}
	.go.on {
		opacity: 1;
		scale: 1;
		pointer-events: auto;
	}
	.go.on:active {
		scale: 0.88;
		transition-duration: 150ms, 80ms, 220ms;
	}
	@media (min-width: 40rem) {
		.go {
			right: 1.25rem;
		}
	}
	form:focus-within .go {
		translate: 0 -3px;
	}
	.go svg {
		transition: translate 200ms var(--ease);
	}
	@media (hover: hover) {
		.go:hover svg {
			translate: 2px 0;
		}
	}

	.panel {
		position: absolute;
		z-index: 20;
		left: 0;
		right: 0;
		top: calc(100% + 0.5rem);
		padding: 0.375rem;
		background: var(--bg);
		border: 4px solid;
		border-radius: 1.5rem;
		box-shadow: 0 3px 0 0 currentColor;
		transform-origin: top center;
		opacity: 0;
		translate: 0 -6px;
		scale: 0.97;
		visibility: hidden;
		pointer-events: none;
		transition:
			opacity 120ms ease,
			translate 160ms var(--ease),
			scale 160ms var(--ease),
			visibility 0s linear 160ms;
	}
	.panel.open {
		opacity: 1;
		translate: 0 0;
		scale: 1;
		visibility: visible;
		pointer-events: auto;
		transition:
			opacity 160ms ease,
			translate 280ms var(--ease),
			scale 280ms var(--ease),
			visibility 0s;
	}

	.marker {
		position: absolute;
		top: 0;
		left: 0.375rem;
		right: 0.375rem;
		border-radius: 1rem;
		background: var(--hover);
		opacity: 0;
		pointer-events: none;
		transition:
			opacity 120ms ease,
			translate 220ms var(--ease),
			height 220ms var(--ease);
	}
	.marker.on {
		opacity: 1;
	}
	.marker.snap {
		transition: opacity 120ms ease;
	}

	li {
		position: relative;
		overflow: hidden;
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		padding: 0.5rem 1rem;
		white-space: nowrap;
		cursor: pointer;
	}
	li b {
		flex-shrink: 0;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	li span {
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--muted);
	}

	@media (prefers-reduced-motion: reduce) {
		.field,
		.go,
		.go svg,
		.panel,
		.marker {
			transition: none;
		}
	}
</style>
