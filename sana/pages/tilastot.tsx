import script from "../web/ts/stats.ts" with { type: "file" };
import type { Numbers } from "../src/numbers.ts";
import { WRITING } from "./look.ts";
import type { Page } from "./page.ts";
import { Raw } from "./raw.tsx";
import type { Styles } from "./style.ts";

const STYLES: Styles = {
	".tiles": {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(9rem, 1fr))",
		gap: "0.75rem",
		marginTop: "1.5rem",
	},
	".tiles div": { margin: 0, padding: "0.75rem 1rem", border: "2px solid var(--line)", borderRadius: "var(--r)" },
	".tiles dt, .tiles dd:last-child": { fontSize: "var(--text-sm)", color: "var(--muted)" },
	".tiles .big": { fontSize: "1.75rem", fontWeight: 700, lineHeight: 1.2, overflowWrap: "anywhere" },
	".grid": { display: "grid", gap: "0 2rem" },
	".bars": {
		display: "grid",
		gridTemplateColumns: "max-content minmax(3rem, 1fr) max-content",
		gap: "0 0.75rem",
		marginBlock: "0.5rem 1rem",
		padding: 0,
		listStyle: "none",
		fontVariantNumeric: "tabular-nums",
	},
	".bars li": {
		display: "grid",
		gridColumn: "1 / -1",
		gridTemplateColumns: "subgrid",
		alignItems: "center",
		margin: 0,
		padding: "0.125rem 0.375rem",
		borderRadius: "var(--r-sm)",
	},
	".bars .k": { fontWeight: 400 },
	".bars b.k": { fontWeight: 700 },
	".bars .v": { textAlign: "right", fontSize: "var(--text-sm)", color: "var(--muted)" },
	".track": { display: "block", height: "0.625rem" },
	".fill": {
		display: "block",
		width: "var(--w)",
		height: "100%",
		background: "var(--accent)",
		borderRadius: "0 var(--r-sm) var(--r-sm) 0",
	},
	".bars.wide": { gridTemplateColumns: "minmax(0, max-content) minmax(3rem, 1fr) max-content" },
	".columns": { marginBlock: "0.5rem 1.5rem" },
	".columns ol": {
		display: "grid",
		gridTemplateColumns: "repeat(var(--n), minmax(0, 1fr))",
		alignItems: "end",
		gap: "2px",
		height: "8rem",
		marginBottom: "1.5rem",
		padding: 0,
		borderBottom: "2px solid var(--line)",
		listStyle: "none",
	},
	".columns li": { position: "relative", margin: 0, display: "flex", alignItems: "flex-end", height: "100%" },
	".columns .fill": { width: "100%", height: "var(--h)", borderRadius: "var(--r-sm) var(--r-sm) 0 0" },
	".columns .k": {
		position: "absolute",
		top: "calc(100% + 0.25rem)",
		left: "50%",
		translate: "-50% 0",
		fontSize: "var(--text-xs)",
		color: "var(--muted)",
		fontVariantNumeric: "tabular-nums",
	},
	".columns li::after": {
		content: "attr(aria-label)",
		position: "absolute",
		bottom: "calc(100% + 0.25rem)",
		left: "50%",
		zIndex: 1,
		translate: "-50% 0",
		padding: "0.25rem 0.5rem",
		borderRadius: "var(--r-sm)",
		background: "var(--fg)",
		color: "var(--bg)",
		fontSize: "var(--text-xs)",
		whiteSpace: "nowrap",
		pointerEvents: "none",
		opacity: 0,
		transition: "opacity 150ms ease",
	},
	// Labels near the edges stay inside the page.
	".columns li:nth-child(-n + 5)::after": { left: 0, translate: "0 0" },
	".columns li:nth-last-child(-n + 5)::after": { left: "auto", right: 0, translate: "0 0" },
	".columns li:hover::after": { opacity: 1 },
	".columns figcaption": { fontSize: "var(--text-sm)", color: "var(--muted)", textAlign: "right" },
	".scroll": { overflowX: "auto" },
	".stats table": { width: "100%", borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" },
	".stats th, .stats td": { padding: "0.375rem 0.5rem", borderBottom: "1px solid var(--line)", textAlign: "right" },
	".stats th:first-child": { paddingLeft: 0, textAlign: "left" },
	".stats thead th": { fontSize: "var(--text-sm)", fontWeight: 400, color: "var(--muted)" },
	".stats tbody th": { fontWeight: 400 },
	".records": { display: "grid", gap: "0.75rem" },
	".records div": { margin: 0 },
	".records dt": { fontSize: "var(--text-sm)", color: "var(--muted)" },
	".records dd": {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "baseline",
		gap: "0.5rem",
		fontSize: "var(--text-xl)",
		overflowWrap: "anywhere",
	},
	".own-stats textarea": { minHeight: "7rem", resize: "vertical", marginTop: "1rem" },
	"#status": { color: "var(--muted)" },
	"#status:empty": { display: "none" },
	".compare": { marginTop: "1rem" },
	".compare th:first-child": { width: "50%" },
	".compare td:nth-child(2)": { fontWeight: 700 },
	"@media (hover: hover)": {
		".bars li:hover, .stats tbody tr:hover": { background: "var(--tint)" },
		".columns li:hover .fill": { opacity: 0.75 },
	},
	"@media (min-width: 40rem)": {
		".grid": { gridTemplateColumns: "1fr 1fr" },
		".records div": { display: "grid", gridTemplateColumns: "16rem minmax(0, 1fr)", alignItems: "baseline", gap: "1rem" },
	},
};

export const tilastot: Page<Numbers> = {
	title: "Tilastoja – aaropus",
	description: "Suomen kieli numeroina: yleisimmät kirjaimet, sanat ja päätteet, sanojen ja lauseiden pituudet sekä sanakirjan ennätykset.",
	path: "/tilastot",
	script,
	styles: [WRITING, STYLES],
	main: ({ sentences, tokens, lemmas, finnish, tiles, letters, words, firsts, ends, starts, wordLengths, lemmaLengths, sentenceLengths, doubles, pairs, harmony, sources, records }) => (
		<article class="stats">
			<h1>Suomi numeroina</h1>
			<p class="lead">{sentences} esimerkkilausetta, {tokens} sanaa ja {lemmas} sanakirjan sanaa laskettuna. Luvut lasketaan uudelleen aina, kun aineisto päivittyy.</p>
			<dl class="tiles"><Raw html={tiles} /></dl>
			<section aria-labelledby="letters"><h2 id="letters">Kirjaimet</h2><p>Kuinka suuri osa tekstin kirjaimista on mitäkin. Vokaalit on lihavoitu.</p><Raw html={letters} /></section>
			<section aria-labelledby="words">
				<h2 id="words">Sanat</h2>
				<div class="grid">
					<div><h3>Yleisimmät sanat</h3><Raw html={words} /></div>
					<div><h3>Lause alkaa näin</h3><Raw html={firsts} /></div>
					<div><h3>Yleisimmät päätteet</h3><p class="note">Sanojen kolme viimeistä kirjainta, osuus kaikista sanoista. Mukana viisikirjaimiset ja pidemmät.</p><Raw html={ends} /></div>
					<div><h3>Sanakirjan sana alkaa</h3><Raw html={starts} /></div>
				</div>
			</section>
			<section aria-labelledby="lengths"><h2 id="lengths">Pituudet</h2><h3>Sanan pituus tekstissä</h3><Raw html={wordLengths} /><h3>Sanakirjan sanan pituus</h3><Raw html={lemmaLengths} /><h3>Lauseen pituus</h3><p class="note">Esimerkeiksi on valittu lyhyehköjä lauseita, joten hyvin pitkiä on vähän.</p><Raw html={sentenceLengths} /></section>
			<section aria-labelledby="sounds">
				<h2 id="sounds">Äänteet</h2>
				<div class="grid">
					<div><h3>Kaksoiskirjaimet</h3><p class="note">Kertaa sataa sanaa kohti.</p><Raw html={doubles} /></div>
					<div><h3>Vokaaliparit</h3><p class="note">Kaksi eri vokaalia peräkkäin, kertaa sataa sanaa kohti.</p><Raw html={pairs} /></div>
				</div>
				<h3>Vokaalisointu</h3>
				<p class="note">Sanakirjan sanat sen mukaan, mitä vokaaleja niissä on. Molempia on yleensä yhdyssanoissa ja lainasanoissa.</p>
				<Raw html={harmony} />
			</section>
			<section aria-labelledby="sources">
				<h2 id="sources">Lähteittäin</h2>
				<div class="scroll">
					<table class="sources">
						<thead>
							<tr>
								<th scope="col">Lähde</th>
								<th scope="col">Lauseita</th>
								<th scope="col">Sanaa lauseessa</th>
								<th scope="col">Kirjainta sanassa</th>
							</tr>
						</thead>{" "}
						<tbody><Raw html={sources} /></tbody>
					</table>
				</div>
			</section>
			<section aria-labelledby="records">
				<h2 id="records">Ennätykset</h2>
				<p>Etsi lisää <a href="/sanat?palindromi=1&jarj=pisin">palindromeja</a> tai <a href="/sanat?vahintaan=28&jarj=pisin">pitkiä sanoja</a> sanalistasta.</p>
				<dl class="records"><Raw html={records} /></dl>
			</section>
			<section aria-labelledby="own" class="own-stats" data-finnish={finnish}>
				<h2 id="own">Omat luvut</h2>
				<p>Kirjoita tai liitä teksti, niin näet sen luvut suomen rinnalla. Teksti pysyy selaimessasi.</p>
				<label for="text" class="sr-only">Oma teksti</label>{" "}
				<textarea id="text" data-keep="sana-tilastot" lang="fi" maxlength={10000} spellcheck={false} placeholder="Kirjoita tai liitä teksti tähän…" />
				<p role="status" id="status" />
				<table id="text-stats" class="compare" hidden>
					<thead>
						<tr>
							<th scope="col" />
							<th scope="col">Sinun tekstisi</th>
							<th scope="col">Suomi</th>
						</tr>
					</thead>{" "}
					<tbody />
				</table>
				<div id="word-stats" hidden>
					<h3>Katsomasi ja tallentamasi sanat</h3>
					<p class="note">Lasketaan <a href="/omat">omista sanoistasi</a>, jotka pysyvät tässä selaimessa tai tililläsi.</p>
					<table class="compare">
						<thead>
							<tr>
								<th scope="col" />
								<th scope="col">Sinun sanasi</th>
								<th scope="col">Sanakirja</th>
							</tr>
						</thead>{" "}
						<tbody />
					</table>
				</div>
			</section>
		</article>
	),
};
