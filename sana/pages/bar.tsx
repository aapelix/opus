import type { Site } from "./page.ts";
import type { Styles } from "./style.ts";

/** BAR is for the header, which is as wide as the text below it: the way home and the search. */
export const BAR: Styles = {
	".bar": {
		"--logo": "2.75rem",
		display: "flex",
		alignItems: "center",
		gap: "1rem",
		padding: "0.75rem max(1.5rem, 50% - var(--width) / 2 + 1.5rem)",
	},
	".logo": { flexShrink: 0, borderRadius: "var(--r-sm)" },
	".logo img": { width: "var(--logo)", height: "var(--logo)" },
	".logo:focus-visible, .go:focus-visible": { outline: "2px solid", outlineOffset: "2px" },
	".search": { position: "relative", width: "100%", minWidth: 0 },
	".field": {
		width: "100%",
		padding: "0.5rem 3rem 0.5rem 0",
		fontSize: "var(--text-lg)",
		lineHeight: "1.75rem",
		borderBottom: "2px solid var(--line)",
		borderRadius: 0,
		outline: "none",
		appearance: "none",
		transition: "border-color 150ms ease",
	},
	".field:placeholder-shown": { paddingRight: 0 },
	".field:focus": { borderColor: "currentColor" },
	".field::placeholder": { transition: "opacity 200ms ease" },
	".field:focus::placeholder": { opacity: 0.45 },
	".field::-webkit-search-cancel-button": { appearance: "none" },
	".go": {
		position: "absolute",
		right: 0,
		top: 0,
		bottom: 0,
		margin: "auto 0",
		width: "2rem",
		height: "2rem",
		display: "grid",
		placeItems: "center",
		borderRadius: "var(--round)",
		background: "var(--fg)",
		color: "var(--bg)",
		cursor: "pointer",
		opacity: 0,
		scale: 0.5,
		pointerEvents: "none",
		transition: "opacity 150ms ease, scale 250ms var(--ease)",
	},
	".field:not(:placeholder-shown) + .go": { opacity: 1, scale: 1, pointerEvents: "auto" },
	".field:not(:placeholder-shown) + .go:active": { scale: 0.88, transitionDuration: "150ms, 80ms" },
	".go svg": { transition: "translate 200ms var(--ease)" },
	".panel": {
		position: "absolute",
		zIndex: 20,
		left: "calc(-1rem - var(--logo))",
		right: 0,
		top: "calc(100% + 0.5rem)",
		padding: "0.375rem",
		background: "var(--bg)",
		border: "2px solid",
		borderRadius: "var(--r)",
		transformOrigin: "top center",
		opacity: 0,
		translate: "0 -6px",
		scale: 0.97,
		visibility: "hidden",
		pointerEvents: "none",
		transition: "opacity 120ms ease, translate 160ms var(--ease), scale 160ms var(--ease), visibility 0s linear 160ms",
	},
	".panel.open": {
		opacity: 1,
		translate: "0 0",
		scale: 1,
		visibility: "visible",
		pointerEvents: "auto",
		transition: "opacity 160ms ease, translate 280ms var(--ease), scale 280ms var(--ease), visibility 0s",
	},
	".panel a": {
		position: "relative",
		overflow: "hidden",
		display: "flex",
		alignItems: "baseline",
		gap: "0.5rem",
		padding: "0.5rem 1rem",
		whiteSpace: "nowrap",
	},
	".panel b": { flexShrink: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" },
	".panel span": { overflow: "hidden", textOverflow: "ellipsis", color: "var(--muted)" },
	".marker": {
		position: "absolute",
		top: 0,
		left: "0.375rem",
		right: "0.375rem",
		borderRadius: "calc(var(--r) - 0.375rem)",
		background: "var(--tint)",
		opacity: 0,
		pointerEvents: "none",
		transition: "opacity 120ms ease, translate 220ms var(--ease), height 220ms var(--ease)",
	},
	".marker.on": { opacity: 1 },
	".marker.snap": { transition: "opacity 120ms ease" },
	"@media (hover: hover)": {
		".go:hover svg": { translate: "2px 0" },
	},
	// The bar stays on top as the page scrolls.
	"@media (min-width: 40rem)": {
		".bar": {
			position: "sticky",
			top: 0,
			zIndex: 10,
			background: "color-mix(in srgb, var(--bg) 85%, transparent)",
			backdropFilter: "blur(12px)",
			WebkitBackdropFilter: "blur(12px)",
		},
	},
};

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
