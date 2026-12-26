import script from "../web/ts/words.ts" with { type: "file" };
import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

export const WORDS: Styles = {
	"#filters": { marginTop: "1.5rem" },
	"#kuvio": { width: "100%", fontSize: "var(--text-xl)" },
	kbd: {
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
		padding: "0 0.3rem",
		borderRadius: "var(--r-sm)",
		background: "var(--tint)",
	},
	".explore .row": {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(9rem, 1fr))",
		alignItems: "end",
		gap: "0.75rem",
		marginTop: "1rem",
	},
	".row label:not(.check)": { display: "grid", gap: "0.25rem", fontSize: "var(--text-sm)", color: "var(--muted)" },
	'.row input:not([type="checkbox"]), .row select': {
		width: "100%",
		height: "2.75rem",
		fontSize: "var(--text-base)",
		color: "var(--fg)",
	},
	".row .check": { minHeight: "2.75rem" },
	".letters, .presets": {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: "0.375rem",
		marginTop: "1.25rem",
	},
	".page .letters button": {
		minWidth: "2.25rem",
		padding: "0.25rem 0.5rem",
		borderColor: "var(--line)",
		textTransform: "uppercase",
	},
	".page .presets button": { padding: "0.25rem 0.75rem", borderColor: "var(--line)", fontSize: "var(--text-sm)" },
	"#count": { marginTop: "1.5rem", fontWeight: 700 },
	".page .results": {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(11rem, 1fr))",
		gap: "0 1rem",
		padding: 0,
		listStyle: "none",
	},
	".page .results li": {
		margin: 0,
		paddingBlock: "0.25rem",
		borderBottom: "1px solid var(--line)",
		overflowWrap: "anywhere",
	},
	"#more": { marginTop: "1.5rem" },
};

export const sanat: Page<{ files: string; count: string; letters: string[] }> = {
	title: "Sanat – aaropus",
	description: "Selaa nykysuomen sanoja: etsi kuviolla kuten k??la tai *kko ja rajaa pituuden, tavujen, sanaluokan ja vokaalien mukaan.",
	path: "/sanat",
	script,
	styles: [WORDS],
	main: ({ files, count, letters }) => (
		<section class="explore" data-files={files}>
			<h1>Sanat</h1>
			<p class="lead">Kaikki {count} nykysuomen sanaa. Etsi kuviolla tai rajaa pituuden, tavujen, sanaluokan ja vokaalien mukaan.</p>
			<form id="filters" role="search" aria-label="Rajaa sanoja">
				<label for="kuvio" class="sr-only">Kuvio</label>{" "}
				<input id="kuvio" name="kuvio" type="search" placeholder="Kuvio, esim. k??la tai *kko" autocomplete="off" autocapitalize="off" spellcheck={false} enterkeyhint="search" />
				<p class="note"><kbd>?</kbd> on yksi kirjain ja <kbd>*</kbd> mitä tahansa. Ilman niitä haetaan sanan alusta.</p>
				<div class="row">
					<label>Vähintään <input name="vahintaan" type="number" min={1} max={60} inputmode="numeric" /></label>{" "}
					<label>Enintään <input name="enintaan" type="number" min={1} max={60} inputmode="numeric" /></label>{" "}
					<label>
						Tavuja{" "}
						<select name="tavuja">
							<option value="">kaikki</option>{" "}
							<option value="1">1</option>
							<option value="2">2</option>
							<option value="3">3</option>
							<option value="4">4</option>
							<option value="5">5</option>
							<option value="6">6</option>
							<option value="7">7</option>
							<option value="8">8</option>
							<option value="9">9</option>
							<option value="10">10</option>
						</select>
					</label>{" "}
					<label>
						Sanaluokka{" "}
						<select name="luokka">
							<option value="">kaikki</option>{" "}
							<option value="1">substantiivi</option>{" "}
							<option value="2">adjektiivi</option>{" "}
							<option value="4">verbi</option>{" "}
							<option value="8">adverbi</option>{" "}
							<option value="muu">muu</option>
						</select>
					</label>{" "}
					<label>
						Vokaalit{" "}
						<select name="sointu">
							<option value="">kaikki</option>{" "}
							<option value="taka">vain a, o, u</option>{" "}
							<option value="etu">vain ä, ö, y</option>{" "}
							<option value="ei">vain e, i</option>{" "}
							<option value="molemmat">sekaisin</option>
						</select>
					</label>{" "}
					<label>
						Järjestys{" "}
						<select name="jarj">
							<option value="">aakkoset</option>{" "}
							<option value="takaperin">lopusta</option>{" "}
							<option value="pisin">pisin ensin</option>{" "}
							<option value="lyhyin">lyhyin ensin</option>
						</select>
					</label>{" "}
					<label class="check"><input name="palindromi" type="checkbox" value="1" /> Palindromit</label>
				</div>
			</form>
			<nav aria-label="Alkukirjain" class="letters">{letters.map((c) => <button type="button" data-q={`kuvio=${c}`}>{c}</button>)}</nav>
			<p class="presets">Kokeile:<button type="button" data-q="palindromi=1&jarj=pisin">palindromit</button><button type="button" data-q="vahintaan=28&jarj=pisin">pisimmät</button><button type="button" data-q="kuvio=*kko">*kko</button><button type="button" data-q="kuvio=k??la">k??la</button><button type="button" data-q="tavuja=1">yksitavuiset</button><button type="button" data-q="kuvio=*ella&luokka=4&jarj=takaperin">verbit -ella</button></p>
			<p role="status" id="count">Valitse kirjain tai kirjoita kuvio.</p>
			<noscript><p>Sanalista tarvitsee JavaScriptin.</p></noscript>
			<ol id="results" class="results" />
			<button type="button" id="more" hidden>Näytä lisää</button>
		</section>
	),
};
