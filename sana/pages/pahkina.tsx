import type { Page } from "./page.ts";

export const pahkina: Page = {
	title: "Pähkinä – aaropus",
	description: "Joka päivä uusi suomen kielen pähkinä: arvaa sana, kokoa sanonta, muuta lause potentiaaliin tai päättele, mistä lainaus on.",
	path: "/pahkina",
	css: "game",
	js: "game.js",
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
