<script lang="ts">
	import { onMount } from 'svelte';
	import { api, wordUrl } from '#lib/api.js';
	import Hl from '#lib/Hl.svelte';
	import { copy, saveText, savedText } from '#lib/text.js';
	import type { Mark, Suggestions } from '#lib/types.js';
	import WriteHead from '#lib/WriteHead.svelte';

	type Picked = { start: number; end: number; word: string };

	const WORD = /\p{Alphabetic}(?:[\p{Alphabetic}-]*\p{Alphabetic})?/gu;
	let area: HTMLTextAreaElement;
	let text = $state('');
	let marks: Mark[] = $state.raw([]);
	let current: Picked | null = $state.raw(null);
	let found: { word: string; s: Suggestions } | null = $state.raw(null);
	let failed = $state(false);
	let status = $state('');
	let markTimer: ReturnType<typeof setTimeout> | undefined;
	let pickTimer: ReturnType<typeof setTimeout> | undefined;
	let markCtrl: AbortController | undefined;
	let wordCtrl: AbortController | undefined;

	const pieces = $derived.by(() => {
		const all: { start: number; end: number; kind: 'synonyms' | 'idiom' | 'none'; current: boolean }[] = marks.map(
			(m) => ({
				start: m.start,
				end: m.end,
				kind: m.synonyms ? 'synonyms' : m.idioms ? 'idiom' : 'none',
				current: current?.start === m.start
			})
		);
		if (current && !marks.some((m) => m.start === current?.start))
			all.push({ start: current.start, end: current.end, kind: 'none', current: true });
		all.sort((a, b) => a.start - b.start);
		const out: { text: string; mark?: (typeof all)[number] }[] = [];
		let upTo = 0;
		for (const m of all) {
			if (m.start < upTo) continue;
			out.push({ text: text.slice(upTo, m.start) }, { text: text.slice(m.start, m.end), mark: m });
			upTo = m.end;
		}
		out.push({ text: text.slice(upTo) + '\n' });
		return out;
	});

	function check() {
		clearTimeout(markTimer);
		markCtrl?.abort();
		if (!text.trim()) {
			status = '';
			return;
		}
		markTimer = setTimeout(async () => {
			const c = (markCtrl = new AbortController());
			try {
				marks = await api.marks(text, c.signal);
				status = marks.length ? '' : 'Ei ehdotuksia.';
			} catch (error) {
				if ((error as Error).name === 'AbortError') return;
				status = 'Ehdotuksia ei saatu.';
				console.error('Could not check the text.', error);
			}
		}, 400);
	}

	async function pick() {
		const pos = area.selectionStart;
		if (document.activeElement !== area || pos !== area.selectionEnd) return;
		let hit: Picked | null = null;
		for (const m of text.matchAll(WORD)) {
			if (m.index <= pos && pos <= m.index + m[0].length) hit = { start: m.index, end: m.index + m[0].length, word: m[0] };
		}
		if (hit && current && hit.start === current.start && hit.word === current.word) return;
		wordCtrl?.abort();
		if (!hit) return;
		current = hit;
		const from = Math.max(...['.', '!', '?', '\n'].map((c) => (hit.start ? text.lastIndexOf(c, hit.start - 1) : -1))) + 1;
		const rest = text.slice(hit.end).search(/[.!?\n]/);
		const sentence = text.slice(from, rest < 0 ? undefined : hit.end + rest);
		const c = (wordCtrl = new AbortController());
		try {
			const s = await api.alternatives({ sentence, word: hit.word }, c.signal);
			if (current === hit) {
				found = { word: hit.word, s };
				failed = false;
			}
		} catch (error) {
			if ((error as Error).name === 'AbortError') return;
			if (current === hit) {
				current = null;
				found = null;
				failed = true;
			}
			console.error('Could not load suggestions.', error);
		}
	}

	function later(event: Event) {
		clearTimeout(pickTimer);
		pickTimer = setTimeout(pick, event.type === 'click' ? 0 : 300);
	}

	function input(event: Event) {
		saveText(text);
		marks = [];
		current = null;
		wordCtrl?.abort();
		if (!text.trim()) {
			found = null;
			failed = false;
		}
		check();
		later(event);
	}

	function replace(word: string) {
		if (!current) return;
		const { start, end } = current;
		area.focus();
		area.setSelectionRange(start, end);
		if (!document.execCommand('insertText', false, word)) {
			area.setRangeText(word, start, end, 'end');
			area.dispatchEvent(new Event('input'));
		}
	}

	async function copyText() {
		status = (await copy(text)) ? 'Kopioitu.' : 'Kopiointi ei onnistunut.';
	}

	onMount(() => {
		text = savedText();
		check();
		return () => {
			clearTimeout(markTimer);
			clearTimeout(pickTimer);
			markCtrl?.abort();
			wordCtrl?.abort();
		};
	});
</script>

<svelte:head><title>Tyhmennys käsin – aaropus</title></svelte:head>

<section>
	<WriteHead manual={true} />
	<p>Klikkaa tekstistä sanaa, niin näet millä sen voisi korvata. Viiva: sanalle on synonyymejä. Pisteet: samaa tarkoittava sanonta.</p>
	<div class="cols">
	<div>
		<label for="write-text" class="sr-only">Teksti</label>
		<div class="editor">
		<div aria-hidden="true" class="mirror">
			{#each pieces as p, i (i)}{#if p.mark}<mark data-kind={p.mark.kind} data-current={p.mark.current || undefined}
						>{p.text}</mark
					>{:else}{p.text}{/if}{/each}
		</div>
		<textarea
			id="write-text"
			lang="fi"
			maxlength="10000"
			spellcheck="false"
			placeholder="Kirjoita tai liitä teksti tähän…"
			bind:this={area}
			bind:value={text}
			oninput={input}
			onclick={later}
			onkeyup={later}
		></textarea>
		</div>
		<div class="actions">
			<button type="button" onclick={copyText}>Kopioi</button>
			<p role="status">{status}</p>
		</div>
	</div>
	<aside aria-label="Ehdotukset" aria-live="polite">
		{#if failed}
			<p class="empty">Ehdotuksia ei saatu.</p>
		{:else if !found}
			<p class="empty">Valitse sana tekstistä.</p>
		{:else}
			{@const s = found.s}
			<h2>{found.word}</h2>
			{#each s.readings as r, i (i)}
				<p><a href={wordUrl(r.lemma)} target="_blank">{r.lemma}</a>{r.def ? ` – ${r.def}` : ''}</p>
				{#if r.synonyms.length}
					<ul class="swaps">
						{#each r.synonyms as x, j (j)}
							{#each x.forms as form, k (k)}
								<li>
									<button type="button" title={x.lemma} onclick={() => replace(form)}
										>{form}{#if x.register.length}<small> {x.register.join(', ')}</small>{/if}</button
									>
								</li>
							{/each}
						{/each}
					</ul>
				{/if}
			{/each}
			{#if s.idioms.length}
				<h3>Sama sanontana</h3>
				<ul>
					{#each s.idioms as i, k (k)}<li><b>{i.phrase}</b> <small>{i.gloss}</small></li>{/each}
				</ul>
			{/if}
			{#if s.sayings.length}
				<h3>Sanontoja tästä sanasta</h3>
				<ul>
					{#each s.sayings as i, k (k)}<li><b>{i.phrase}</b> <small>{i.gloss}</small></li>{/each}
				</ul>
			{/if}
			{#if s.examples.length}
				<h3>Esimerkkejä</h3>
				<ul>
					{#each s.examples as x, k (k)}
						<li>
							<Hl text={x.text} />
							<small>{#if x.url && /^https?:/.test(x.url)}<a href={x.url} target="_blank">{x.source}</a>{:else}{x.source}{/if}</small>
						</li>
					{/each}
				</ul>
			{/if}
			{#if !s.readings.length && !s.idioms.length && !s.sayings.length && !s.examples.length}
				<p>Ei löytyny mitään.</p>
			{/if}
		{/if}
	</aside>
	</div>
</section>

<style>
	.cols {
		display: grid;
		gap: 2rem;
		margin-top: 1rem;
	}
	@media (min-width: 900px) {
		section {
			width: min(calc(100vw - 3rem), 64rem);
			margin-left: 50%;
			translate: -50% 0;
		}
		.cols {
			grid-template-columns: minmax(0, 1fr) 18rem;
		}
		aside {
			position: sticky;
			top: 1.5rem;
			align-self: start;
		}
	}
	.editor {
		position: relative;
	}
	.mirror,
	textarea {
		font: inherit;
		line-height: 1.6;
		letter-spacing: inherit;
		padding: 0.5rem 0.875rem;
		border: 2px solid;
		border-radius: 1rem;
		white-space: pre-wrap;
		overflow-wrap: break-word;
	}
	.mirror {
		min-height: 12rem;
		color: transparent;
		border-color: transparent;
	}
	textarea {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		resize: none;
		overflow: hidden;
		background: transparent;
	}
	mark {
		background: transparent;
		color: transparent;
		text-decoration-line: underline;
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
		text-decoration-color: color-mix(in srgb, var(--fg) 45%, transparent);
	}
	mark[data-kind='idiom'] {
		text-decoration-style: dotted;
		text-decoration-thickness: 3px;
	}
	mark[data-kind='none'] {
		text-decoration-line: none;
	}
	mark[data-current] {
		background: var(--mark);
		border-radius: 0.25rem;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		margin-top: 1rem;
	}
	.actions p,
	.empty {
		margin: 0;
		color: var(--muted);
	}
	aside {
		border-top: 2px solid var(--line);
		padding-top: 1rem;
		font-size: 0.95rem;
		overflow-wrap: break-word;
	}
	@media (min-width: 900px) {
		aside {
			border-top: none;
			padding-top: 0;
			border-left: 2px solid var(--line);
			padding-left: 1.25rem;
		}
	}
	aside h2 {
		margin-top: 0;
	}
	aside h3 {
		font-size: 1rem;
	}
	.swaps {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin-block: 0.5rem 1rem;
	}
	.swaps button {
		padding: 0.125rem 0.75rem;
	}
	aside li {
		margin-block: 0.375rem;
	}
	aside li small {
		display: block;
	}
	.swaps li small {
		display: inline;
	}
</style>
