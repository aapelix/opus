import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

export const ABOUT: Styles = {
	".about dd": { color: "var(--muted)" },
	".about dd:last-child": { fontSize: "var(--text-xs)" },
};

export const tietoa: Page = {
	title: "Tietoa – aaropus",
	description: "Mistä aaropuksen sanat, merkitykset, taivutukset ja esimerkit tulevat ja millä lisensseillä.",
	path: "/tietoa",
	styles: [ABOUT],
	main: () => (
		<article class="about">
			<h1>Tietoa</h1>
			<p class="lead">aaropus kokoaa suomen sanat, niiden merkitykset, taivutukset, esimerkit, sanonnat ja riimit yhteen hakuun. Aineistot ovat avoimia, ja niiden lähteet ja lisenssit on lueteltu alla.</p>
			<section>
				<h2>Sanat ja taivutukset</h2>
				<dl>
					<div>
						<dt><a href="https://kotus.fi/sanakirjat/kielitoimiston-sanakirja/nykysuomen-sana-aineistot/nykysuomen-sanalista/">Nykysuomen sanalista</a></dt>
						<dd>Kotimaisten kielten keskus. Sanojen perusta ja taivutustyypit.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
					<div>
						<dt><a href="https://en.wiktionary.org">Englanninkielinen Wikisanakirja</a></dt>
						<dd>Lisää sanoja ja taivutustyyppejä, <a href="https://kaikki.org">kaikki.org</a>-aineiston kautta.</dd>
						<dd><a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fi">CC BY-SA 4.0</a></dd>
					</div>
					<div>
						<dt><a href="https://kaino.kotus.fi/vks/">Vanhan kirjasuomen sanakirja</a> ja <a href="https://kaino.kotus.fi/sms/">Suomen murteiden sanakirja</a></dt>
						<dd>Kotimaisten kielten keskus. Vanhoja ja murteellisia sanoja selityksineen ja esimerkkeineen. Niiden taivutustyypit on päätelty koneellisesti sanan lopusta, joten ne voivat olla vääriä; jos tyyppi on epävarma, sanaa ei taivuteta.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
					<div>
						<dt><a href="https://kaino.kotus.fi/suomi-ruotsi/">Suomi–ruotsi-suursanakirja</a> ja <a href="https://finto.fi/yso/fi/">Yleinen suomalainen ontologia YSO</a></dt>
						<dd>Kotimaisten kielten keskus ja Kansalliskirjasto. Yhdyssanoja, jotka muilta puuttuvat. Ne taipuvat loppuosansa mukaan.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
				</dl>
			</section>
			<section>
				<h2>Synonyymit ja käsitteet</h2>
				<dl>
					<div id="wordnet">
						<dt><a href="https://www.kielipankki.fi/corpora/finnwordnet/">FinnWordNet</a></dt>
						<dd>Helsingin yliopisto. Synonyymit. Ne on ryhmitelty englannin <a href="https://wordnet.princeton.edu">Princeton WordNetin</a> merkitysten mukaan, ja ryhmien englanninkieliset sanat ovat siitä. Epävarmat ja väljät käännökset on jätetty pois.</dd>
						<dd>Suomenkieliset sanat: <a href="https://creativecommons.org/licenses/by/3.0/deed.fi">CC BY 3.0</a></dd>
						<dd>WordNet 3.0 Copyright 2006 by Princeton University. All rights reserved. <a href="https://wordnet.princeton.edu/license-and-commercial-use">WordNetin lisenssi</a></dd>
					</div>
					<div>
						<dt><a href="https://finto.fi/yso/fi/">Yleinen suomalainen ontologia YSO</a></dt>
						<dd>Kansalliskirjasto. Käsitteiden ylä- ja alakäsitteet, liittyvät käsitteet, määritelmät sekä englannin- ja ruotsinkieliset nimet.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
				</dl>
			</section>
			<section>
				<h2>Merkitykset, esimerkit ja sanonnat</h2>
				<dl>
					<div>
						<dt><a href="https://fi.wiktionary.org">Wikisanakirja</a></dt>
						<dd>Suomenkielinen Wikisanakirja.</dd>
						<dd><a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fi">CC BY-SA 4.0</a></dd>
					</div>
					<div>
						<dt><a href="https://en.wiktionary.org">Englanninkielinen Wikisanakirja</a></dt>
						<dd>Lisää sanontoja ja sananlaskuja englanninkielisine selityksineen, <a href="https://kaikki.org">kaikki.org</a>-aineiston kautta.</dd>
						<dd><a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fi">CC BY-SA 4.0</a></dd>
					</div>
				</dl>
			</section>
			<section>
				<h2>Käännökset ja ääntäminen</h2>
				<dl>
					<div>
						<dt><a href="https://en.wiktionary.org">Englanninkielinen Wikisanakirja</a></dt>
						<dd>Sanojen englanninkieliset vastineet, esimerkit käännöksineen ja ääntäminen, <a href="https://kaikki.org">kaikki.org</a>-aineiston kautta.</dd>
						<dd><a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fi">CC BY-SA 4.0</a></dd>
					</div>
					<div>
						<dt><a href="https://kaino.kotus.fi/suomi-ruotsi/">Suomi–ruotsi-suursanakirja</a></dt>
						<dd>Kotimaisten kielten keskus. Sanojen ruotsinkieliset vastineet ja esimerkit käännöksineen. Lyhenteet on kirjoitettu auki koneellisesti.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
				</dl>
			</section>
			<section>
				<h2>Alkuperä</h2>
				<dl>
					<div>
						<dt><a href="https://kaino.kotus.fi/ses/">Suomen etymologinen sanakirja</a></dt>
						<dd>Kotimaisten kielten keskus. Sanojen alkuperä, vastineet sukukielissä, varhaisimmat tiedot ja levikki murteissa. Tiedot on muotoiltu sanakirjan tekstistä koneellisesti: kielten nimet ja lyhenteet on kirjoitettu auki, ja sanan ikä sukukielissä on päätelty kaukaisimmasta mainitusta vastineesta. Yhdyssanoille näytetään loppuosan alkuperä.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
				</dl>
			</section>
			<section>
				<h2>Muut esimerkit</h2>
				<dl>
					<div>
						<dt><a href="https://www.gutenberg.org/browse/languages/fi">Project Gutenberg</a></dt>
						<dd>Suomenkieliset kirjat, joiden tekijät ja suomentajat ovat kuolleet yli 70 vuotta sitten, kuten Aleksis Kiven <a href="https://www.gutenberg.org/ebooks/11940">Seitsemän veljestä</a> (1870) ja Elias Lönnrotin <a href="https://www.gutenberg.org/ebooks/65851">Suomen Kansan Sanalaskuja</a> (1842). Vanha kirjoitusasu on nykyaikaistettu koneellisesti.</dd>
						<dd>Tekijänoikeus rauennut</dd>
					</div>
					<div>
						<dt><a href="https://fi.wikisource.org/wiki/Raamattu_1776/Sananlaskujen_kirja">Sananlaskujen kirja</a></dt>
						<dd>Raamatun vuoden 1776 suomennos Wikiaineistosta. Kirjoitusasu on nykyaikaistettu koneellisesti.</dd>
						<dd>Tekijänoikeus rauennut</dd>
					</div>
					<div>
						<dt><a href="https://avoindata.eduskunta.fi">Eduskunnan täysistunnot</a> ja <a href="https://opendata.finlex.fi">Finlex</a></dt>
						<dd>Puheita ja säädöstekstejä.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
					<div>
						<dt><a href="https://fi.wikipedia.org">Wikipedia</a></dt>
						<dd>Suomenkielinen Wikipedia.</dd>
						<dd><a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fi">CC BY-SA 4.0</a></dd>
					</div>
					<div>
						<dt><a href="https://tatoeba.org/fi">Tatoeba</a></dt>
						<dd>Arkisia lauseita, jotka ovat kirjoittaneet suomea äidinkielenään puhuvat. Tekijä on mainittu lauseen kohdalla.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/2.0/fr/deed.fi">CC BY 2.0 FR</a></dd>
					</div>
				</dl>
				<p>Esimerkit on sijoitettu merkitysten alle koneellisesti, joten osa voi olla väärän merkityksen kohdalla.</p>
			</section>
			<section>
				<h2>Arpoja</h2>
				<dl>
					<div>
						<dt><a href="https://www.avoindata.fi/data/fi/dataset/none">Väestötietojärjestelmän suomalaisten nimiaineistot</a></dt>
						<dd>Digi- ja väestötietovirasto. Yleisimmät etunimet ja sukunimet.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
					<div>
						<dt><a href="https://koodistot.suomi.fi">Kuntaluettelo</a></dt>
						<dd>Kuntien nimet Suomi.fi-koodistoista.</dd>
						<dd><a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a></dd>
					</div>
				</dl>
				<p>Satunnaisten lauseiden rakenteet on otettu Wikipedian, Tatoeban ja eduskunnan lauseista. Sanat on vaihdettu arvottuihin, joten lauseet eivät kerro alkuperäisten sisällöstä mitään.</p>
			</section>
			<section>
				<h2>Käännös</h2>
				<p>Käännökset tekee DeepSeek V4.1 Flash -kielimalli ja varalla Googlen Gemma 4, molemmat Cloudflaren palvelimilla. Tekstiä ei tallenneta eikä käytetä tekoälyn opettamiseen.</p>
			</section>
			<section>
				<h2>Tietosuoja ja ehdot</h2>
				<p>Sivustoa ylläpitää Aaro Larjo (<a href="mailto:hello@aapelix.dev">hello@aapelix.dev</a>). Lue <a href="/tietosuoja">tietosuojaseloste</a> ja <a href="/ehdot">käyttöehdot</a>.</p>
			</section>
			<section>
				<h2>Haku ja taivutusmuotojen muodostaminen</h2>
				<p>Osana tämän sivuston omaa koodia. Aineistojen lisenssit eivät koske tämän sivun lähdekoodia.</p>
			</section>
		</article>
	),
};
