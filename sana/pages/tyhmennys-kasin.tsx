import type { Page } from "./page.ts";

export const tyhmennysKasin: Page = {
	title: "Tyhmennys käsin – aaropus",
	description: "Tyhmennä teksti itse: vaihda sanoja synonyymeihin ja sanontoihin.",
	path: "/tyhmennys/kasin",
	js: "manual.js",
	css: "manual",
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
