import script from "../web/ts/manual.ts" with { type: "file" };
import { WRITING } from "./look.ts";
import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

export const MANUAL: Styles = {
	".cols": { display: "grid", gap: "2rem", marginTop: "1rem" },
	".editor": { position: "relative" },
	"#mirror, textarea": {
		font: "inherit",
		lineHeight: 1.6,
		letterSpacing: "inherit",
		padding: "0.5rem 0.875rem",
		border: "2px solid",
		borderRadius: "var(--r)",
		whiteSpace: "pre-wrap",
		overflowWrap: "break-word",
	},
	"#mirror": { minHeight: "12rem", color: "transparent", borderColor: "transparent" },
	textarea: {
		position: "absolute",
		inset: 0,
		height: "100%",
		resize: "none",
		overflow: "hidden",
		background: "transparent",
	},
	mark: {
		background: "transparent",
		color: "transparent",
		textDecorationLine: "underline",
		textDecorationThickness: "2px",
		textUnderlineOffset: "4px",
		textDecorationColor: "color-mix(in srgb, var(--fg) 45%, transparent)",
	},
	'mark[data-kind="idiom"]': { textDecorationStyle: "dotted", textDecorationThickness: "3px" },
	'mark[data-kind="none"]': { textDecorationLine: "none" },
	"mark[data-current]": { background: "var(--mark)", borderRadius: "var(--r-sm)" },
	aside: {
		borderTop: "2px solid var(--line)",
		paddingTop: "1rem",
		fontSize: "var(--text-base)",
		overflowWrap: "break-word",
	},
	"aside h2": { marginTop: 0 },
	"aside h3": { fontSize: "var(--text-base)" },
	"aside li": { marginBlock: "0.375rem" },
	"aside li small": { display: "block" },
	".swaps": { display: "flex", flexWrap: "wrap", gap: "0.375rem", marginBlock: "0.5rem 1rem" },
	".swaps button": { padding: "0.125rem 0.75rem" },
	".swaps li small": { display: "inline" },
	"@media (min-width: 900px)": {
		body: { "--width": "67rem" },
		".cols": { gridTemplateColumns: "minmax(0, 1fr) 18rem" },
		aside: {
			position: "sticky",
			top: "5.5rem",
			alignSelf: "start",
			borderTop: "none",
			paddingTop: 0,
			borderLeft: "2px solid var(--line)",
			paddingLeft: "1.25rem",
		},
	},
};

export const tyhmennysKasin: Page = {
	title: "Tyhmennys käsin – aaropus",
	description: "Tyhmennä teksti itse: vaihda sanoja synonyymeihin ja sanontoihin.",
	path: "/tyhmennys/kasin",
	script,
	styles: [WRITING, MANUAL],
	main: () => (
		<section>
			<h1>Tyhmennys</h1>
			<nav aria-label="Tapa" class="pills">
				<a href="/tyhmennys" aria-current="false">Automaattinen</a>{" "}
				<a href="/tyhmennys/kasin" aria-current="page">Käsin</a>
			</nav>
			<p>Klikkaa tekstistä sanaa, niin näet millä sen voisi korvata. Viiva: sanalle on synonyymejä. Pisteet: samaa tarkoittava sanonta.</p>
			<div class="cols">
				<div>
					<label for="text" class="sr-only">Teksti</label>
					<div class="editor">
						<div aria-hidden={true} id="mirror" />
						<textarea id="text" lang="fi" maxlength={10000} spellcheck={false} placeholder="Kirjoita tai liitä teksti tähän…" />
					</div>
					<div class="actions">
						<button type="button" id="copy">Kopioi</button>
						<p role="status" id="status" />
					</div>
				</div>
				<aside id="found" aria-label="Ehdotukset" aria-live="polite" data-empty="Valitse sana tekstistä." />
			</div>
		</section>
	),
};
