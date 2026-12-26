import type { Page } from "./page.ts";

export const tyhmennys: Page = {
	title: "Tyhmennys – aaropus",
	description: "Kirjoita teksti ja katso, miten siitä tulee tyhmempi.",
	path: "/tyhmennys",
	css: "funny",
	js: "funny.js",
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
