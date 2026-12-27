import script from "../web/ts/game.ts" with { type: "file" };
import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

const STYLES: Styles = {
	".nut": { "--right": "#15803d", "--near": "#facc15", maxWidth: "36rem" },
	".nut h2": { marginTop: 0 },
	// The board takes the height that the keys and the rest leave.
	".nut:has(.board)": {
		"--key": "clamp(2.75rem, 7.5svh, 3.25rem)",
		"--cell": "clamp(1.75rem, (100svh - 15rem - 3 * var(--key)) / 6, 3.25rem)",
	},
	".page:has(.board, .comb)": { paddingTop: "0.5rem" },
	".page .nut:has(.board, .comb) h1": { marginBottom: "0.25rem" },
	".nut .name": { display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "0 0.75rem" },
	".nut .name > *": { margin: 0 },
	".nut .round": {
		marginTop: "1.5rem",
		paddingTop: "1.5rem",
		borderTop: "2px solid var(--line)",
		outline: "none",
		scrollMarginTop: "1rem",
	},
	".nut .ask": { fontSize: "var(--text-lg)" },
	".nut .gap": { display: "inline-block", width: "4rem", borderBottom: "2px solid" },
	".nut .options": { display: "grid", gap: "0.5rem", marginTop: "1rem" },
	".page .options button": {
		width: "100%",
		padding: "0.625rem 1rem",
		borderRadius: "var(--r)",
		textAlign: "left",
		overflowWrap: "anywhere",
	},
	".nut .tries li": { fontSize: "var(--text-lg)", fontWeight: 700 },
	".nut .tries li:has(s)": { fontWeight: 400, color: "var(--muted)" },
	".nut .won::after": { content: '" ✓" / ""' },
	".nut .write input, .nut .write textarea": {
		display: "block",
		width: "100%",
		marginTop: "1rem",
		fontSize: "var(--text-lg)",
		resize: "none",
	},
	".nut .actions": { display: "flex", flexWrap: "wrap", gap: "0.5rem 0.75rem", marginTop: "1rem" },
	".page .nut .quiet": { borderColor: "transparent", textDecoration: "underline", textUnderlineOffset: "3px" },
	".page button:disabled": { opacity: 0.4, cursor: "default", pointerEvents: "none" },
	".nut .say": { minHeight: "1.6em", fontWeight: 700 },
	".nut .tiles": { display: "flex", flexWrap: "wrap", gap: "0.375rem", minHeight: "3rem", marginTop: "1rem" },
	".nut .placed": { paddingBottom: "0.5rem", borderBottom: "2px solid var(--line)", minHeight: "3.75rem" },
	".page .tile": {
		minWidth: "2.75rem",
		minHeight: "2.75rem",
		padding: "0.25rem 0.75rem",
		borderRadius: "calc(var(--r) / 2)",
		fontSize: "var(--text-lg)",
	},
	".nut .letters .tile": { paddingInline: 0, fontWeight: 700, textTransform: "uppercase" },
	".page .board": { display: "grid", gap: "0.375rem", marginBlock: "0.75rem 0", padding: 0, listStyle: "none" },
	".page .board li": {
		display: "grid",
		gridTemplateColumns: "repeat(var(--n), minmax(0, var(--cell)))",
		justifyContent: "center",
		gap: "0.375rem",
		margin: 0,
	},
	".cell": {
		position: "relative",
		display: "grid",
		placeItems: "center",
		aspectRatio: 1,
		border: "2px solid var(--line)",
		borderRadius: "calc(var(--r) / 2)",
		fontSize: "min(var(--text-2xl), 0.6 * var(--cell))",
		fontWeight: 700,
		lineHeight: 1,
		textTransform: "uppercase",
	},
	// The shape tells the same as the color.
	".page .nut .right": {
		borderColor: "var(--right)",
		borderRadius: "var(--round)",
		background: "var(--right)",
		color: "white",
	},
	".page .nut .near": { border: "2px dashed #111", background: "var(--near)", color: "#111" },
	".page .nut .no": { borderColor: "transparent", background: "var(--tint)", color: "var(--muted)" },
	".nut .board + .say": { marginBlock: "0.25rem", textAlign: "center" },
	".keys": { display: "grid", gap: "0.375rem" },
	".keys div": { display: "flex", justifyContent: "center", gap: "0.25rem" },
	".page .keys button": {
		flex: "1 1 0",
		maxWidth: "2.75rem",
		minWidth: 0,
		height: "var(--key)",
		padding: 0,
		borderRadius: "calc(var(--r) / 2)",
		fontWeight: 700,
		textTransform: "uppercase",
		touchAction: "manipulation",
	},
	".page .keys .wide": { flexGrow: 1.6, maxWidth: "4.5rem" },
	"@media (max-width: 40rem)": {
		".keys": { marginInline: "-1.125rem" },
		".keys div": { gap: "0.1875rem" },
	},
	".nut .typed": {
		marginTop: "0.75rem",
		fontSize: "clamp(1.5rem, 8vw, 2.25rem)",
		fontWeight: 700,
		lineHeight: 1.2,
		textAlign: "center",
		textTransform: "uppercase",
		overflowWrap: "anywhere",
	},
	".nut .typed + .say": { textAlign: "center" },
	// Rows of two, three and two letters, the middle one in the middle.
	".comb": {
		display: "grid",
		gridTemplateColumns: "repeat(6, clamp(1.75rem, 5.5svh, 2.25rem))",
		justifyContent: "center",
		gap: "0.375rem",
		marginBlock: "0.75rem",
	},
	".page .comb button": {
		gridColumn: "span 2",
		aspectRatio: 1,
		padding: 0,
		borderRadius: "var(--round)",
		fontSize: "var(--text-2xl)",
		fontWeight: 700,
		lineHeight: 1,
		textTransform: "uppercase",
		touchAction: "manipulation",
	},
	".page .comb button:first-child, .page .comb button:nth-child(6)": { gridColumn: "2 / span 2" },
	".page .comb .middle": { borderColor: "var(--near)", background: "var(--near)", color: "#111" },
	".comb + .actions": { justifyContent: "center" },
	".found": { display: "flex", flexWrap: "wrap", gap: "0.125rem 0.75rem" },
	".nut .end": { marginTop: "2rem", paddingTop: "1.5rem", borderTop: "2px solid var(--line)", outline: "none" },
	".nut .end h3": { marginTop: 0 },
	".nut .run": { fontSize: "var(--text-lg)" },
	".nut .run b": { fontSize: "3rem", lineHeight: 1 },
	".page .week": { display: "flex", gap: "0.375rem", marginBlock: "1rem", padding: 0, listStyle: "none" },
	".page .week li": {
		display: "grid",
		placeItems: "center",
		width: "2.5rem",
		aspectRatio: 1,
		margin: 0,
		border: "2px dashed var(--line)",
		borderRadius: "var(--round)",
		fontSize: "var(--text-sm)",
		color: "var(--muted)",
	},
	".page .week .yes": { border: "2px solid var(--right)", background: "var(--right)", color: "white" },
};

export const pahkina: Page = {
	title: "Pähkinä – aaropus",
	description: "Joka päivä uusi suomen kielen pähkinä: arvaa sana, kokoa sanonta, muuta lause potentiaaliin tai päättele, mistä lainaus on.",
	path: "/pahkina",
	styles: [STYLES],
	script,
	main: () => (
		<section class="nut">
			<h1>Pähkinä</h1>
			<div id="game">
				<p id="wait">Haetaan päivän pähkinää…</p>
				<noscript><p>Pähkinä tarvitsee JavaScriptin.</p></noscript>
			</div>
			<p role="status" id="said" class="sr-only" />
		</section>
	),
};
