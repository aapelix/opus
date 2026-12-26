import worker from "../web/ts/editor.ts" with { type: "file" };
import script from "../web/ts/edit.ts" with { type: "file" };
import { ASIDE, WRITING } from "./look.ts";
import type { Page, Site } from "./page.ts";
import type { Styles } from "./style.ts";

const STYLES: Styles = {
	'mark[data-kind="idiom"]': { textDecorationStyle: "dotted", textDecorationThickness: "3px" },
	'mark[data-kind="none"]': { textDecorationLine: "none" },
	".swaps": { display: "flex", flexWrap: "wrap", gap: "0.375rem", marginBlock: "0.5rem 1rem" },
	".swaps li small": { display: "inline" },
	".swaps button": { padding: "0.125rem 0.75rem", textAlign: "left", overflowWrap: "anywhere" },
	".page h3.kind": { margin: 0, color: "var(--muted)", fontSize: "var(--text-sm)" },
	".kind + .swaps": { marginBlock: "0.25rem 0.75rem" },
};

export const muokkaus: Page<{ size: number; site: Site }> = {
	title: "Muokkaus – aaropus",
	description: "Muokkaa suomenkielistä tekstiä: tee lauseesta epävarma, kysymys, imperfekti tai konditionaali, ja vaihda sanoja synonyymeihin. Teksti ei lähde laitteeltasi.",
	path: "/muokkaus",
	script,
	worker,
	styles: [WRITING, ASIDE, STYLES],
	main: ({ size, site }) => (
		<section class="ph-no-capture">
			<h1>Muokkaus</h1>
			<p>Klikkaa tekstistä sanaa, niin näet, miten sen lauseen voisi sanoa toisin ja millä sanan voisi korvata. Viiva: sanalle on synonyymejä. Pisteet: samaa tarkoittava sanonta.</p>
			<p class="note">Teksti ei lähde laitteeltasi: muutokset tehdään selaimessasi. Sitä varten selain lataa ensimmäisellä kerralla sanakirjan, noin {Math.ceil(size / 1_000_000)} Mt.</p>
			<div class="cols">
				<div>
					<label for="text" class="sr-only">Muokattava teksti</label>
					<div class="editor">
						<div aria-hidden={true} id="mirror" />
						<textarea id="text" data-keep="sana-muokkaus" lang="fi" maxlength={10000} spellcheck={false} data-worker={site.script(worker)} data-files={`${site.path("spell.bin")} ${site.path("edit.bin")}`} data-size={size} placeholder="Kirjoita tai liitä teksti tähän…" />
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
