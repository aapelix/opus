import type { Page } from "./page.ts";

export const ehdot: Page = {
	title: "Käyttöehdot – aaropus",
	description: "aaropuksen ja Plus-tilauksen käyttöehdot.",
	path: "/ehdot",
	main: () => (
		<article class="about">
			<h1>Käyttöehdot</h1>
			<p class="lead">Nämä ehdot koskevat aaropusta: sanakirjaa, käännöstä, tiliä ja Plus-tilausta. Palvelua ylläpitää Aaro Larjo (<a href="mailto:hello@aapelix.dev">hello@aapelix.dev</a>).</p>
			<section>
				<h2>Palvelu</h2>
				<p>Sanakirjaa ja muita työkaluja voi käyttää maksutta ilman tiliä. Tekoälyä käyttäviä työkaluja, kuten käännöstä, voi käyttää päivittäin rajallisesti: kirjautumatta kaikkien yhteisestä määrästä, kirjautuneena omasta. Kaikki työkalut käyttävät samaa määrää.</p>
				<p>Pyrimme pitämään palvelun toiminnassa, mutta emme lupaa katkotonta toimintaa. Sanakirjan aineistoihin sovelletaan niiden omia lisenssejä, jotka on lueteltu <a href="/tietoa">Tietoa</a>-sivulla.</p>
			</section>
			<section>
				<h2>Tekoälyn käyttö</h2>
				<p>Käyttö mitataan sen laskennan mukaan, jonka kielimalli pyyntöösi oikeasti käyttää, joten pitkä teksti vie enemmän kuin lyhyt. Tilisivulla ja tekoälytyökalujen alla näet, kuinka monta prosenttia päivän käytöstäsi olet käyttänyt.</p>
				<p>Pyyntö menee läpi niin kauan kuin käyttöä on jäljellä, joten päivän viimeinen pyyntö voi viedä käytön hieman yli rajan. Epäonnistunutta pyyntöä ei lasketa käyttöön. Käyttö nollautuu joka yö kello 2 Suomen aikaa, kesäaikaan kello 3.</p>
				<p>Ilmaisia määriä voidaan muuttaa. Plussan määrää emme pienennä kesken maksetun jakson.</p>
			</section>
			<section>
				<h2>Käännökset</h2>
				<p>Käännökset tekee tekoäly, joka voi erehtyä. Tarkista tärkeät käännökset itse. Lähetä vain tekstiä, jota sinulla on oikeus käyttää.</p>
			</section>
			<section>
				<h2>Tili</h2>
				<p>Tili on henkilökohtainen, ja kirjautumiskoodit ovat vain sinulle. Voit poistaa tilin milloin tahansa <a href="/tili">tilisivulla</a>. Samalla mahdollinen Plus-tilaus päättyy heti, eikä jäljellä olevaa maksettua aikaa hyvitetä, ellei peruuttamisoikeutesi ole vielä voimassa.</p>
			</section>
			<section>
				<h2>Plus</h2>
				<p>Plus maksaa 2 € kuukaudessa tai 20 € vuodessa. Hinnat sisältävät arvonlisäveron. Plussalla saat joka päivä kolme kertaa enemmän tekoälyn käyttöä kuin ilmaisella tilillä, eivätkä muut käyttäjät vie sitä sinulta. Plussalla voit myös kääntää pidempiä tekstejä ja useammalle kielelle.</p>
				<p>Plus-tilauksen myy ja laskuttaa Stripe jälleenmyyjänä (merchant of record), ja se vastaa maksuista, kuiteista ja veroista. Maksuun sovelletaan myös Stripen ehtoja, jotka näet maksusivulla. Palvelun toimittaa aaropus.</p>
				<p>Tilaus jatkuu jakso kerrallaan, kunnes perut sen. Voit perua tilauksen milloin tahansa tilisivun Hallitse tilausta -painikkeella. Plus on voimassa maksetun jakson loppuun, eikä käyttämättömästä ajasta tehdä hyvitystä.</p>
				<p>Jos hinta muuttuu, ilmoitamme siitä vähintään 30 päivää etukäteen sähköpostitse. Uusi hinta koskee vasta ilmoituksen jälkeen alkavaa jaksoa, ja voit perua tilauksen ennen sitä.</p>
			</section>
			<section>
				<h2>Peruuttamisoikeus</h2>
				<p>Kuluttajana voit peruuttaa tilauksen 14 päivän kuluessa sen tekemisestä ilmoittamalla siitä osoitteeseen <a href="mailto:hello@aapelix.dev">hello@aapelix.dev</a>. Koska Plus alkaa heti pyynnöstäsi, palautamme maksun, josta on vähennetty jo käytettyä aikaa vastaava osuus.</p>
			</section>
			<section>
				<h2>Kielletty käyttö</h2>
				<p>Älä yritä kiertää tekoälyn käyttörajoja esimerkiksi useilla tileillä, kuormita palvelua automaattisilla pyynnöillä äläkä käytä sitä lainvastaiseen toimintaan. Voimme sulkea tilin, jota käytetään näin. Jos suljettuun tiliin kuuluu Plus-tilaus, palautamme käyttämättömän osuuden.</p>
			</section>
			<section>
				<h2>Vastuu</h2>
				<p>Palvelu tarjotaan sellaisenaan. Emme vastaa välillisistä vahingoista, kuten käännösvirheiden seurauksista, siltä osin kuin laki sen sallii. Tämä ei rajoita kuluttajansuojalain mukaisia oikeuksiasi.</p>
			</section>
			<section>
				<h2>Muutokset ja palvelun päättyminen</h2>
				<p>Ilmoitamme olennaisista ehtojen muutoksista tällä sivulla ja Plus-tilaajille sähköpostitse ennen kuin ne tulevat voimaan. Jos lopetamme Plussan tai koko palvelun, palautamme maksetun jakson käyttämättömän osuuden.</p>
			</section>
			<section>
				<h2>Sovellettava laki ja riidat</h2>
				<p>Ehtoihin sovelletaan Suomen lakia. Jos emme pääse sopuun, voit kuluttajana viedä asian <a href="https://www.kuluttajariita.fi">kuluttajariitalautakuntaan</a> sen jälkeen, kun olet ensin ollut yhteydessä <a href="https://www.kkv.fi/kuluttaja-asiat/kuluttajaneuvonta/">kuluttajaneuvontaan</a>.</p>
			</section>
			<p>Viimeksi päivitetty 22.12.2026.</p>
		</article>
	),
};
