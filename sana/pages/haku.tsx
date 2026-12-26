import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

/** PARTS is for a compound and what it is made of. */
export const PARTS: Styles = {
	".sum": { fontSize: "var(--text-xl)", overflowWrap: "anywhere" },
	".sum span, .parts dd": { color: "var(--muted)" },
};

/** FOUND is for what the engine finds. */
export const FOUND: Styles = {
	".hits": { marginTop: "1.5rem" },
	".hits li": { paddingBlock: "0.875rem", borderBottom: "1px solid var(--line)" },
	".hits a": {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "baseline",
		gap: "0.5rem",
		width: "fit-content",
		maxWidth: "100%",
		textDecoration: "none",
	},
	".hits b": {
		fontSize: "var(--text-2xl)",
		overflowWrap: "anywhere",
		textDecoration: "underline",
		textDecorationThickness: "2px",
		textUnderlineOffset: "4px",
		textDecorationColor: "transparent",
		transition: "text-decoration-color 150ms ease",
	},
	".hits p": { marginBlock: "0.25rem 0", color: "var(--muted)" },
	"@media (hover: hover)": {
		".hits a:hover b": { textDecorationColor: "currentColor" },
	},
};

/** haku is shown before anything is searched for. */
export const haku: Page = {
	title: "Haku – aaropus",
	noindex: true,
	hasFocus: true,
	main: () => (
		<section aria-labelledby="results-title">
			<h1 id="results-title">Haku</h1>
			<p>Haes ny jotai ees.</p>
		</section>
	),
};
