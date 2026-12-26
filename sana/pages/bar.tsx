import type { Site } from "./page.ts";

export const Bar = ({ query, focus, site }: { query: string; focus: boolean; site: Site }) => (
	<header class="bar">
		<a href="/" aria-label="aaropus, etusivu" class="logo"><img alt="" src={site.path("logo.png")} width={229} height={229} /></a>
		<form action="/s" method="get" role="search" class="search">
			<input id="search" type="search" name="q" value={query} autofocus={focus} placeholder="Hae mitäpi huvittaa..." autocomplete="off" autocapitalize="off" spellcheck={false} enterkeyhint="search" role="combobox" aria-expanded="false" aria-controls="suggest" aria-autocomplete="list" list={undefined} class="field" />{" "}
			<button type="submit" aria-label="Hae" tabindex={-1} class="go">
				<svg viewBox="0 0 24 24" width={20} height={20} aria-hidden={true}><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>
			</button>
			<div class="panel">
				<div class="marker snap" />
				<div id="suggest" role="listbox" aria-label="Ehdotukset" />
			</div>
		</form>
	</header>
);
