<script lang="ts">
	let dark = $state(document.documentElement.dataset.theme === 'dark');

	function toggle() {
		dark = !dark;
		const theme = dark ? 'dark' : 'light';
		document.documentElement.dataset.theme = theme;
		try {
			localStorage.setItem('theme', theme);
		} catch {}
	}
</script>

<button type="button" onclick={toggle} aria-label="Tumma tila" aria-pressed={dark} title={dark ? 'Vaalea tila' : 'Tumma tila'}>
	<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
		{#if dark}
			<circle cx="12" cy="12" r="4.5" fill="currentColor" />
			<g stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
				<path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
			</g>
		{:else}
			<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" />
		{/if}
	</svg>
</button>

<style>
	button {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border-radius: 999px;
		cursor: pointer;
		transition:
			background-color 150ms ease,
			scale 150ms cubic-bezier(0.23, 1, 0.32, 1);
	}

	@media (hover: hover) {
		button:hover {
			background: var(--tint);
		}
	}

	button:active {
		scale: 0.9;
	}

	button:focus-visible {
		outline: 2px solid;
		outline-offset: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		button {
			transition: none;
		}
	}
</style>
