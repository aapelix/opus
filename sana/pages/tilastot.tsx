import { Raw } from "./raw.tsx";
import type { Numbers } from "../src/numbers.ts";
import type { Page } from "./page.ts";

export const tilastot: Page<Numbers> = {
	title: "Tilastoja – aaropus",
	description: "Suomen kieli numeroina: yleisimmät kirjaimet, sanat ja päätteet, sanojen ja lauseiden pituudet sekä sanakirjan ennätykset.",
	path: "/tilastot",
	js: "stats.js",
	css: "stats",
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
