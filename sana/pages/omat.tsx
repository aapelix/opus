import type { Page } from "./page.ts";

export const omat: Page = {
	title: "Omat sanat – aaropus",
	path: "/omat",
	noindex: true,
	css: "omat",
	js: "omat.js",
	main: () => (
		<section class="mine">
			<h1>Omat sanat</h1>
			<p id="local">Tallentamasi sanat ja katsomiesi sanojen historia pysyvät tässä selaimessa. <a href="/tili">Kirjaudu</a>, niin ne kulkevat mukanasi laitteelta toiselle.</p>
			<p id="synced" hidden>Sanat tallentuvat myös tilillesi, joten ne näkyvät kaikilla laitteilla, joilla olet kirjautunut.</p>
			<h2>Tallennetut <span class="chip" id="saved-count" /></h2>
			<ul id="saved" class="list" data-empty="Et ole vielä tallentanut sanoja. Tallenna sana sen sivulta tähdellä." />
			<h2>Historia</h2>
			<ul id="history" class="list" data-empty="Katsomasi sanat näkyvät tässä." />
			<div class="actions">
				<label class="check"><input type="checkbox" id="keep" checked /> Pidä historiaa</label>{" "}
				<button type="button" id="clear">Tyhjennä historia</button>
			</div>
		</section>
	),
};
