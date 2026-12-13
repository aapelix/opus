<script lang="ts">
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
	let timer: ReturnType<typeof setTimeout> | undefined;
	let ctrl: AbortController | undefined;

	function input() {
		clearTimeout(timer);
		ctrl?.abort();
		active = -1;
		const query = value.trim();
		if (!query) {
			items = [];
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
		goto(wordUrl(w));
	}

	function key(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			open = false;
			return;
		}
		if (!open || !items.length) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const n = items.length;
			active = event.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n : active) - 1;
		} else if (event.key === 'Enter' && active >= 0) {
			event.preventDefault();
			const hit = items[active];
			if (hit) choose(hit.w);
		}
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		open = false;
		const query = value.trim();
		goto(query ? `/s?q=${encodeURIComponent(query)}` : '/s');
	}
</script>

<form action="/s" method="get" role="search" onsubmit={submit}>
	<label for="search">Hae sanaa</label>
	<input
		id="search"
		type="search"
		name="q"
		bind:value
		oninput={input}
		onkeydown={key}
		onblur={() => setTimeout(() => (open = false), 150)}
		placeholder="Hae sanaa"
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		enterkeyhint="search"
		role="combobox"
		aria-expanded={open}
		aria-controls="suggest"
		aria-autocomplete="list"
		aria-activedescendant={active >= 0 ? `suggest-${active}` : undefined}
	/>
	<button type="submit">Hae</button>
	<ul id="suggest" role="listbox" aria-label="Ehdotukset" hidden={!open}>
		{#each items as s, i (s.w)}
			<li
				id="suggest-{i}"
				role="option"
				aria-selected={i === active}
				onpointerdown={(e) => {
					e.preventDefault();
					choose(s.w);
				}}
			>
				<b>{s.w}</b>{#if s.d}<span> {s.d}</span>{/if}
			</li>
		{/each}
	</ul>
</form>
