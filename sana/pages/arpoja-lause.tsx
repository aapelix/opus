import script from "../web/ts/random.ts" with { type: "file" };
import { DRAWN } from "./arpoja.tsx";
import { WRITING } from "./look.ts";
import type { Page } from "./page.ts";
import { WORDS } from "./sanat.tsx";

export const arpojaLause: Page = {
	title: "Satunnainen lause – aaropus",
	description: "Arvo suomenkielinen lause, joka on kieliopiltaan oikein ja sisällöltään mitä sattuu.",
	path: "/arpoja/lause",
	styles: [WRITING, WORDS, DRAWN],
	script,
	main: () => (
		<section class="explore">
			<h1>Arpoja</h1>
			<nav aria-label="Mitä arvotaan" class="pills">
				<a href="/arpoja" aria-current="false">Sanoja</a>{" "}
				<a href="/arpoja/lause" aria-current="page">Lause</a>
			</nav>
			<p>Kielioppi on kohdallaan, sisältö mitä sattuu. Kone arpoo sanat lauseeseen ja taivuttaa ne, joten joskus jokin menee vinoon.</p>
			<form id="pick" data-from="/api/lause" aria-label="Millainen lause arvotaan">
				<div class="row">
					<label>
						Pituus{" "}
						<select name="pituus">
							<option value="">mikä vain</option>{" "}
							<option>lyhyt</option>{" "}
							<option value="keski">keskipitkä</option>{" "}
							<option>pitkä</option>
						</select>
					</label>
				</div>
				<p id="out" class="sentence" lang="fi" aria-live="polite" />
				<div class="actions">
					<button type="submit">Arvo uusi</button>{" "}
					<button type="button" id="copy">Kopioi</button>
					<p role="status" id="status" />
				</div>
			</form>
			<noscript><p>Arpoja tarvitsee JavaScriptin.</p></noscript>
			<section id="before" hidden>
				<h2>Aiemmat</h2>
				<ul id="old" />
			</section>
		</section>
	),
};
