import script from "../web/ts/translate.ts" with { type: "file" };
import { WRITING } from "./look.ts";
import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

const STYLES: Styles = {
	textarea: { minHeight: "9rem", resize: "vertical", marginTop: "1rem" },
	".page .pills button": { padding: "0.125rem 0.875rem" },
	'.page .pills [aria-checked="true"]': { background: "var(--fg)", color: "var(--bg)" },
	"#out": {
		minHeight: "9rem",
		padding: "0.5rem 0.875rem",
		border: "2px dashed var(--line)",
		borderRadius: "var(--r)",
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		transition: "opacity 150ms ease",
	},
	'#out[aria-busy="true"]': { opacity: 0.5 },
	".page .note": { marginTop: "1.5rem" },
	".meaning": { marginTop: "0.5rem", color: "var(--muted)" },
	".past h2": { marginTop: "2.5rem" },
	"#history": { marginBlock: "0.75rem 1rem", padding: 0, listStyle: "none" },
	"#history li + li": { borderTop: "1px solid var(--line)" },
	".page #history button": {
		display: "grid",
		justifyContent: "stretch",
		justifyItems: "start",
		width: "100%",
		minHeight: 0,
		padding: "0.625rem 0",
		border: 0,
		borderRadius: 0,
		background: "transparent",
		fontWeight: "inherit",
		textAlign: "left",
		color: "inherit",
	},
	"#history span": { maxWidth: "100%", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
	"#history span + span": { fontSize: "var(--text-sm)", color: "var(--muted)" },
};

export const kaannos: Page = {
	title: "Käännös – aaropus",
	description: "Käännä viesti suomesta englanniksi tai ruotsiksi ja takaisin niin, että merkitys säilyy.",
	path: "/kaannos",
	styles: [WRITING, STYLES],
	script,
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
