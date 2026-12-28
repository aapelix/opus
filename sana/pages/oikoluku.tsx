import script from "../web/ts/spell.ts" with { type: "file" };
import worker from "../web/ts/speller.ts" with { type: "file" };
import { ASIDE, WRITING } from "./look.ts";
import type { Page, Site } from "./page.ts";
import type { Styles } from "./style.ts";

const STYLES: Styles = {
	"mark[data-kind]": {
		textDecorationLine: "underline",
		textDecorationStyle: "wavy",
		textDecorationThickness: "1.5px",
		textUnderlineOffset: "0.25em",
		textDecorationSkipInk: "none",
		textDecorationColor: "var(--accent)",
	},
	'mark[data-kind]:not([data-kind="typo"])': {
		textDecorationStyle: "dotted",
		textDecorationThickness: "2.5px",
	},
	".kind": { color: "var(--muted)", fontSize: "var(--text-sm)" },
	".fixes": { display: "flex", flexWrap: "wrap", gap: "0.375rem", marginBlock: "0.75rem 1rem", listStyle: "none" },
	".fixes li": { margin: 0 },
	".page .fixes button": { minHeight: "2rem", padding: "0.125rem 0.875rem" },
	".page .fixes li:first-child button": { background: "var(--fg)", borderColor: "var(--fg)", color: "var(--bg)" },
	".more": { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem 1rem" },
	".page .more button": { minHeight: "2rem", padding: "0.125rem 0.875rem" },
	".issues": { listStyle: "none" },
	".page .issues button": {
		display: "flex",
		flexWrap: "wrap",
		justifyContent: "flex-start",
		gap: "0 0.5rem",
		width: "100%",
		minHeight: "2.25rem",
		margin: 0,
		padding: "0.25rem 0.5rem",
		border: 0,
		borderRadius: "var(--r-sm)",
		background: "transparent",
		fontWeight: "inherit",
		textAlign: "left",
	},
	".page .issues button:hover": { background: "var(--tint)" },
	".issues :is(s, span)": { minWidth: 0, overflowWrap: "anywhere", whiteSpace: "pre-wrap" },
	".issues s": { textDecorationColor: "var(--accent)" },
	".issues span": { color: "var(--muted)" },
};

export const oikoluku: Page<{ size: number; site: Site }> = {
	title: "Oikoluku – aaropus",
	description: "Tarkista suomenkielisen tekstin oikeinkirjoitus ja kielioppi. Oikoluku etsii kirjoitusvirheet, puuttuvat pilkut ja väärät muodot ja ehdottaa korjauksia ilman tekoälyä. Teksti ei lähde laitteeltasi.",
	path: "/oikoluku",
	script,
	worker,
	styles: [WRITING, ASIDE, STYLES],
	main: ({ size, site }) => (
		<section class="spell ph-no-capture">
			<h1>Oikoluku</h1>
			<p>Kirjoita tai liitä teksti, niin oikoluku alleviivaa virheet. Aaltoviiva: sanaa ei löydy sanakirjasta. Pisteet: pilkku, piste, iso alkukirjain, väli tai sanan muoto on pielessä. Klikkaa alleviivattua kohtaa, niin näet korjausehdotukset. Tarkistus tehdään sanakirjalla ja säännöillä, ei tekoälyllä.</p>
			<p class="note">Teksti ei lähde laitteeltasi: tarkistus tehdään selaimessasi. Sitä varten selain lataa ensimmäisellä kerralla sanakirjan, noin {Math.ceil(size / 1_000_000)} Mt.</p>
			<div class="cols">
				<div>
					<label for="text" class="sr-only">Tarkistettava teksti</label>
					<div class="editor">
						<div aria-hidden={true} id="mirror" />
						<textarea id="text" data-keep="sana-oikoluku" lang="fi" maxlength={10000} spellcheck={false} data-worker={site.script(worker)} data-files={site.path("spell.bin")} data-size={size} placeholder="Kirjoita tai liitä teksti tähän…" />
					</div>
					<div class="actions">
						<button type="button" id="copy">Kopioi</button>
						<p role="status" id="status" />
					</div>
				</div>
				<aside id="found" aria-label="Virheet" aria-live="polite" data-empty="Virheet näkyvät tässä." />
			</div>
		</section>
	),
};
