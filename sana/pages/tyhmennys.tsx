import script from "../web/ts/funny.ts" with { type: "file" };
import { WRITING } from "./look.ts";
import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

const STYLES: Styles = {
	textarea: { minHeight: "9rem", resize: "vertical", marginTop: "1rem" },
	"#out": {
		marginTop: "1rem",
		minHeight: "9rem",
		padding: "0.5rem 0.875rem",
		border: "2px dashed var(--line)",
		borderRadius: "var(--r)",
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	"#out span": {
		cursor: "pointer",
		borderRadius: "var(--r-sm)",
		paddingInline: "0.125rem",
		background: "var(--mark)",
		transition: "background-color 150ms ease",
	},
	"@media (hover: hover)": {
		"#out span:hover": { background: "var(--mark-strong)" },
	},
	"#out [data-original]": {
		background: "transparent",
		textDecoration: "underline dashed color-mix(in srgb, currentColor 35%, transparent)",
		textUnderlineOffset: "3px",
	},
	"#style": { marginTop: "1rem" },
	summary: { width: "fit-content", cursor: "pointer" },
	"#style label": {
		display: "grid",
		gridTemplateColumns: "4rem minmax(0, 14rem) 4rem",
		alignItems: "center",
		gap: "0.75rem",
		marginTop: "0.5rem",
	},
	"#style input": { width: "100%" },
};

export const tyhmennys: Page = {
	title: "Tyhmennys – aaropus",
	description: "Kirjoita teksti ja katso, miten siitä tulee tyhmempi.",
	path: "/tyhmennys",
	styles: [WRITING, STYLES],
	script,
	main: () => (
		<section>
			<h1>Tyhmennys</h1>
			<nav aria-label="Tapa" class="pills">
				<a href="/tyhmennys" aria-current="page">Automaattinen</a>{" "}
				<a href="/tyhmennys/kasin" aria-current="false">Käsin</a>
			</nav>
			<p>Kirjoita tai liitä teksti, niin siitä tulee tyhmempi. Klikkaa korostettua kohtaa, niin saat seuraavan vaihtoehdon.</p>
			<label for="text" class="sr-only">Teksti</label>{" "}
			<textarea id="text" lang="fi" maxlength={10000} spellcheck={false} placeholder="Kirjoita tai liitä teksti tähän…" />{" "}
			<details id="style">
				<summary>Säädä tyyliä</summary>{" "}
				<label>Vähän <input type="range" name="amount" min={-2} max={2} value="0" aria-label="Määrä: vähän–paljon" /> Paljon</label>{" "}
				<label>Rento <input type="range" name="tone" min={-2} max={2} value="0" aria-label="Sävy: rento–juhlava" /> Juhlava</label>{" "}
				<label>Siisti <input type="range" name="rude" min={-1} max={1} value="0" aria-label="Kieli: siisti–törkeä" /> Törkeä</label>
			</details>
			<div id="out" lang="fi" role="region" aria-label="Uusi teksti" aria-live="polite" data-empty="Uusi teksti tulee tähän." />
			<div class="actions">
				<button type="button" id="again">Arvo uudestaan</button>{" "}
				<button type="button" id="copy">Kopioi</button>
				<p role="status" id="status" />
			</div>
		</section>
	),
};
