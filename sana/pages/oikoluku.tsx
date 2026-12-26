import type { Page, Site } from "./page.ts";

export const oikoluku: Page<{ size: number; site: Site }> = {
	title: "Oikoluku – aaropus",
	description: "Tarkista suomenkielisen tekstin oikeinkirjoitus. Oikoluku etsii kirjoitusvirheet sanakirjasta ja ehdottaa korjauksia ilman tekoälyä. Teksti ei lähde laitteeltasi.",
	path: "/oikoluku",
	js: "spell.js",
	css: "spell",
	main: ({ size, site }) => (
		<section class="spell ph-no-capture">
			<h1>Oikoluku</h1>
			<p>Kirjoita tai liitä teksti, niin oikoluku alleviivaa sanat, joita ei löydy sanakirjasta. Klikkaa alleviivattua sanaa, niin näet korjausehdotukset. Tarkistus tehdään sanakirjalla, ei tekoälyllä.</p>
			<p class="note">Teksti ei lähde laitteeltasi: tarkistus tehdään selaimessasi. Sitä varten selain lataa ensimmäisellä kerralla sanakirjan, noin {Math.ceil(size / 1_000_000)} Mt.</p>
			<div class="cols">
				<div>
					<label for="text" class="sr-only">Tarkistettava teksti</label>
					<div class="editor">
						<div aria-hidden={true} id="mirror" />
						<textarea id="text" data-keep="sana-oikoluku" lang="fi" maxlength={10000} spellcheck={false} data-worker={site.path("speller.js")} data-words={site.path("spell.bin")} data-size={size} placeholder="Kirjoita tai liitä teksti tähän…" />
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
