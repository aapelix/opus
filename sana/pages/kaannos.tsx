import type { Page } from "./page.ts";

export const kaannos: Page = {
	title: "Käännös – aaropus",
	description: "Käännä viesti suomesta englanniksi tai ruotsiksi ja takaisin niin, että merkitys säilyy.",
	path: "/kaannos",
	css: "translate",
	js: "translate.js",
	main: () => (
		<section>
			<h1>Käännös</h1>
			<p>Kirjoita tai liitä viesti, niin saat sen toisella kielellä niin kuin sen sanoisi joku, jolle kieli on oma. Sanonnat, slangi ja sävy käännetään merkityksen mukaan, ei sana sanalta.</p>
			<label for="text" class="sr-only">Käännettävä teksti</label>{" "}
			<textarea id="text" data-keep="sana-kaannos" maxlength={3000} data-plus-max={12000} spellcheck={false} placeholder="Kirjoita tai liitä viesti tähän…" />
			<div class="pills" role="radiogroup" aria-label="Kieli, jolle käännetään">
				<button type="button" role="radio" aria-checked="false" data-to="fi">Suomeksi</button>{" "}
				<button type="button" role="radio" aria-checked="false" data-to="en">Englanniksi</button>{" "}
				<button type="button" role="radio" aria-checked="false" data-to="sv">Ruotsiksi</button>{" "}
				<button type="button" role="radio" aria-checked="false" data-to="et" data-plus="">Viroksi <span class="chip">Plus</span></button>
				<button type="button" role="radio" aria-checked="false" data-to="de" data-plus="">Saksaksi <span class="chip">Plus</span></button>
				<button type="button" role="radio" aria-checked="false" data-to="fr" data-plus="">Ranskaksi <span class="chip">Plus</span></button>
				<button type="button" role="radio" aria-checked="false" data-to="es" data-plus="">Espanjaksi <span class="chip">Plus</span></button>
				<button type="button" role="radio" aria-checked="false" data-to="ru" data-plus="">Venäjäksi <span class="chip">Plus</span></button>
			</div>
			<div id="out" role="region" aria-label="Käännös" aria-live="polite" data-empty="Käännös tulee tähän." />
			<p id="meaning" class="meaning" hidden />
			<div class="actions">
				<button type="button" id="go">Käännä</button>{" "}
				<button type="button" id="copy">Kopioi</button>
				<p role="status" id="status" />
			</div>
			<p class="count" id="count" />
			<section id="past" class="past" aria-labelledby="past-title" hidden>
				<h2 id="past-title">Historia</h2>
				<ul id="history" data-empty="Käännöksesi näkyvät tässä." />
				<button type="button" id="forget">Tyhjennä historia</button>
			</section>
			<p class="note">Kääntäjä on tekoäly, joten se voi erehtyä. Tekstiä ei tallenneta eikä käytetä tekoälyn opettamiseen. Plussassa käännökset jäävät historiaan vain tähän selaimeen. <a href="/tietosuoja">Tietosuoja</a></p>
		</section>
	),
};
