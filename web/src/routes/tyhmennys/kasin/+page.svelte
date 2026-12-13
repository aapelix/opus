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
	<div>
		<div aria-hidden="true">
			{#each pieces as p, i (i)}{#if p.mark}<mark data-kind={p.mark.kind} data-current={p.mark.current || undefined}
						>{p.text}</mark
					>{:else}{p.text}{/if}{/each}
		</div>
		<label for="write-text">Teksti</label>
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
		<p role="status">{status}</p>
		<button type="button" onclick={copyText}>Kopioi</button>
	</div>
	<aside aria-label="Ehdotukset" aria-live="polite">
		{#if failed}
			<p>Ehdotuksia ei saatu.</p>
		{:else if !found}
			<p>Valitse sana tekstistä.</p>
		{:else}
			{@const s = found.s}
			<h2>{found.word}</h2>
			{#each s.readings as r, i (i)}
				<p><a href={wordUrl(r.lemma)} target="_blank">{r.lemma}</a>{r.def ? ` – ${r.def}` : ''}</p>
				{#if r.synonyms.length}
					<ul>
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
</section>
