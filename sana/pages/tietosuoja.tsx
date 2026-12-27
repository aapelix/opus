import type { Page } from "./page.ts";
import { ABOUT } from "./tietoa.tsx";

export const tietosuoja: Page = {
	title: "Tietosuoja – aaropus",
	description: "Mitä tietoja aaropus käsittelee, miksi ja kuinka kauan.",
	path: "/tietosuoja",
	styles: [ABOUT],
	main: () => (
		<article class="about">
			<h1>Tietosuoja</h1>
			<p class="lead">Tämä seloste kertoo, mitä tietoja aaropus käsittelee, miksi ja kuinka kauan. Lyhyesti: sanakirjaa voi käyttää ilman tiliä, tilistä tallennetaan sähköpostiosoite, tallentamasi sanat, päivän pähkinän vastaukset ja pelipäivät, eikä työkaluihin kirjoittamiasi tekstejä tallenneta.</p>
			<section>
				<h2>Rekisterinpitäjä</h2>
				<p>Aaro Larjo, <a href="mailto:hello@aapelix.dev">hello@aapelix.dev</a>. Tähän osoitteeseen voit kysyä tietojesi käsittelystä ja käyttää alla lueteltuja oikeuksiasi.</p>
			</section>
			<section>
				<h2>Mitä tietoja käsitellään</h2>
				<dl>
					<div>
						<dt>Tili</dt>
						<dd>Sähköpostiosoite ja satunnainen käyttäjätunniste. Niillä kirjaudut sisään ja tili pysyy sinun. Peruste: sopimus eli <a href="/ehdot">käyttöehdot</a>.</dd>
						<dd>Säilytetään, kunnes poistat tilin.</dd>
					</div>
					<div>
						<dt>Kirjautumiskoodit</dt>
						<dd>Koodista tallennetaan vain tiiviste, josta koodia ei saa takaisin, sekä tieto siitä, mihin osoitteeseen ja milloin koodi lähetettiin. Niillä rajoitetaan, montako koodia yhteen osoitteeseen voi lähettää. Peruste: sopimus ja oikeutettu etu (palvelun turvallisuus).</dd>
						<dd>Koodi on voimassa 15 minuuttia. Tiedot poistetaan noin vuorokauden kuluttua.</dd>
					</div>
					<div>
						<dt>Istunnot</dt>
						<dd>Kirjautumisevästeen tiiviste ja tieto siitä, milloin sitä viimeksi käytettiin. Peruste: sopimus.</dd>
						<dd>Poistuu, kun kirjaudut ulos tai kun istuntoa ei ole käytetty 60 päivään.</dd>
					</div>
					<div>
						<dt>Omat sanat</dt>
						<dd>Kirjautuneena tallentamasi sanat ja katsomiesi sanojen historia sekä ajat, jolloin ne merkittiin. Niillä listat kulkevat mukanasi laitteelta toiselle. Peruste: sopimus.</dd>
						<dd>Historiasta säilytetään 200 uusinta sanaa. Muuten säilytetään, kunnes poistat sanan, tyhjennät historian tai poistat tilin.</dd>
					</div>
					<div>
						<dt>Pähkinä</dt>
						<dd>Kirjautuneena päivän pähkinään antamasi vastaukset. Niiden avulla voit jatkaa samaa peliä toisella laitteella. Peruste: sopimus.</dd>
						<dd>Poistetaan noin kahden päivän kuluttua.</dd>
						<dd>Lisäksi päivät, joina olet pelannut. Niistä lasketaan putkesi. Peruste: sopimus.</dd>
						<dd>Säilytetään, kunnes poistat tilin.</dd>
					</div>
					<div>
						<dt>Tekoälyn käyttö</dt>
						<dd>Kuinka paljon olet tänään käyttänyt tekoälyä. Laskuri on tallennettu käyttäjätunnisteen alle ilman sähköpostiosoitetta. Peruste: sopimus.</dd>
						<dd>Laskuri alkaa alusta joka päivä.</dd>
					</div>
					<div>
						<dt>Plus-tilaus</dt>
						<dd>Stripen asiakas- ja tilaustunniste, tilauksen tila ja kauden päättymispäivä. Korttitietojasi emme näe emmekä tallenna. Peruste: sopimus.</dd>
						<dd>Säilytetään, kunnes poistat tilin.</dd>
					</div>
					<div>
						<dt>Käännettävät tekstit</dt>
						<dd>Teksti lähetetään kielimallille, joka toimii Cloudflaren palvelimilla. Emme tallenna tekstejä, eikä niitä käytetä tekoälyn opettamiseen. Peruste: sopimus.</dd>
						<dd>Ei säilytetä.</dd>
					</div>
					<div>
						<dt>Tyhmennettävät tekstit</dt>
						<dd>Tyhmennykseen kirjoittamasi teksti lähetetään palvelimelle, joka etsii sen sanat sanakirjasta. Tekstiä ei tallenneta. Peruste: sopimus.</dd>
						<dd>Ei säilytetä.</dd>
					</div>
					<div>
						<dt>Oikoluettavat tekstit</dt>
						<dd>Oikoluku toimii selaimessasi, eikä tekstiä lähetetä meille eikä muillekaan. Yksittäinen sana lähtee vain, jos haet sen oikoluvusta sanakirjasta.</dd>
						<dd>Teksti säilyy välilehdessä, kunnes suljet sen. Ohittamasi sanat säilyvät selaimessasi.</dd>
					</div>
					<div>
						<dt>Muokattavat tekstit</dt>
						<dd>Muokkaus toimii selaimessasi, eikä tekstiä lähetetä meille eikä muillekaan. Yksittäinen sana lähtee vain, jos avaat sen sivun sanakirjasta.</dd>
						<dd>Teksti säilyy välilehdessä, kunnes suljet sen.</dd>
					</div>
					<div>
						<dt>Virheilmoitukset</dt>
						<dd>Kun ilmoitat virheestä sanan sivulla, viestisi ja tieto siitä, mitä sanaa se koskee, lähetetään sähköpostina ylläpitäjälle. Emme liitä viestiin tiliäsi emmekä IP-osoitettasi. Sähköpostiosoitteesi saamme vain, jos kirjoitat sen viestiin. Peruste: oikeutettu etu (virheiden korjaaminen).</dd>
						<dd>Säilytetään, kunnes ilmoitus on käsitelty.</dd>
					</div>
					<div>
						<dt>IP-osoite</dt>
						<dd>Käytetään väärinkäytön estämiseen: kirjautumisia, tekoälypyyntöjä ja virheilmoituksia voi tehdä vain tietyn määrän minuutissa. Emme tallenna IP-osoitteita itse. Cloudflare käsittelee niitä toimittaakseen sivuston. Peruste: oikeutettu etu (palvelun turvallisuus).</dd>
						<dd>Ei säilytetä.</dd>
					</div>
					<div>
						<dt>Kävijätilastot</dt>
						<dd>Sivusto käyttää PostHog-analytiikkaa nähdäkseen, mitä sivuja käytetään ja miten sivustoa voisi parantaa. PostHog ei tallenna selaimeesi mitään. Se saa tiedon katsomistasi sivuista osoitteineen, joten myös hakusanasi ja katsomasi sanat, sekä siitä, miltä sivulta tulit, kauanko sivu oli auki ja miten nopeasti se toimi, ja selaimesi tiedot. Lisäksi se saa tiedon hauista, jotka eivät löydä mitään, käännöksen kielestä ja onnistumisesta, pähkinän pelaamisesta ja tuloksesta, sanan tallentamisesta, Plussan tilaamisesta ja sivun virheistä.</dd>
						<dd>Kekkereistä (p.aapelix.dev) PostHog saa samat tiedot sivusta sekä sen, mitä peliä pelataan, millä asetuksilla ja montako pelaajaa on mukana. Huoneen koodia, nimiä, viestejä ja piirroksia se ei saa. Työkaluihin kirjoittamiasi tekstejä se ei saa kummaltakaan sivustolta.</dd>
						<dd> Kävijät se laskee tunnisteella, joka muodostetaan IP-osoitteesta ja selaimen tiedoista ja vaihtuu joka päivä, joten saman päivän käynnit yhdistetään toisiinsa mutta eri päivien eivät. Tiedot kulkevat osoitteen j.aapelix.dev kautta. Peruste: oikeutettu etu (palvelun kehittäminen).</dd>
						<dd>Säilytetään PostHogin säilytysajan mukaan.</dd>
					</div>
				</dl>
			</section>
			<section>
				<h2>Evästeet ja selaimen tallennustila</h2>
				<p>Sivusto ei käytä seuranta- eikä mainosevästeitä. Selaimeesi tallennetaan vain nämä:</p>
				<dl>
					<div>
						<dt><code>__Host-tili</code></dt>
						<dd>Pitää sinut kirjautuneena. Välttämätön tilin käyttämiseen.</dd>
					</div>
					<div>
						<dt><code>__Host-koodi</code></dt>
						<dd>Yhdistää kirjautumiskoodin selaimeen, joka sitä pyysi. Poistuu 15 minuutissa.</dd>
					</div>
					<div>
						<dt>Omat sanat ja historia</dt>
						<dd>Tallentamasi sanat ja katsomiesi sanojen historia tallennetaan selaimeesi. Jos et ole kirjautunut, ne eivät lähde selaimesta. Kirjautuneena ne tallentuvat myös tilillesi, ja ne poistetaan selaimesta, kun kirjaudut ulos. Historian voi tyhjentää tai sen pitämisen lopettaa <a href="/omat">omien sanojen sivulla</a>.</dd>
					</div>
					<div>
						<dt>Pähkinä</dt>
						<dd>Jos et ole kirjautunut, vastauksesi viimeisimpään pähkinään tallennetaan selaimeesi. Ne siirtyvät tilillesi, jos kirjaudut saman päivän aikana. Arvaa sana -pelissä arvaus lähetetään palvelimelle, joka tarkistaa sen sanakirjasta. Arvausta ei siellä tallenneta, ellet ole kirjautunut.</dd>
						<dd>Myös päivät, joina olet pelannut, tallennetaan selaimeesi. Kirjautuneena ne tallentuvat myös tilillesi, ja ne poistetaan selaimesta, kun kirjaudut ulos.</dd>
					</div>
					<div>
						<dt>Teema, käännöksen kieli, käännöshistoria ja keskeneräinen teksti</dt>
						<dd>Tumma tai vaalea tila ja viimeksi valittu kieli tallennetaan selaimeesi, ja kirjoittamasi teksti säilyy välilehdessä, kunnes suljet sen. Plussassa selaimeesi tallentuvat myös 50 viimeisintä käännöstäsi, kunnes tyhjennät historian käännössivulla. Nämä eivät lähde selaimesta.</dd>
					</div>
				</dl>
			</section>
			<section>
				<h2>Kenelle tietoja luovutetaan</h2>
				<p>Emme myy tietoja emmekä luovuta niitä markkinointiin. Seuraavat palveluntarjoajat käsittelevät tietoja puolestamme:</p>
				<dl>
					<div>
						<dt><a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a></dt>
						<dd>Sivuston palvelimet ja tietokanta, kirjautumiskoodien ja virheilmoitusten sähköpostit ja käännösten kielimallit.</dd>
					</div>
					<div>
						<dt><a href="https://stripe.com/fi/privacy">Stripe</a></dt>
						<dd>Plus-tilausten maksut. Stripe myy Plus-tilauksen jälleenmyyjänä ja vastaa itse niistä maksu- ja laskutustiedoista, jotka se kerää maksusivulla. Annamme Stripelle sähköpostiosoitteesi ja käyttäjätunnisteesi, jotta tilaus yhdistyy tiliisi.</dd>
					</div>
					<div>
						<dt><a href="https://posthog.com/privacy">PostHog</a></dt>
						<dd>Kävijätilastot.</dd>
					</div>
				</dl>
				<p>Nämä palveluntarjoajat voivat käsitellä tietoja myös EU:n ja ETA:n ulkopuolella, esimerkiksi Yhdysvalloissa. Siirrot perustuvat EU:n ja Yhdysvaltojen tietosuojakehykseen tai Euroopan komission hyväksymiin vakiolausekkeisiin.</p>
			</section>
			<section>
				<h2>Oikeutesi</h2>
				<p>Sinulla on oikeus saada tietää, mitä tietoja sinusta on tallennettu, ja saada ne koneluettavassa muodossa. Voit pyytää virheellisten tietojen korjaamista ja vastustaa käsittelyä, joka perustuu oikeutettuun etuun. Tilin ja kaikki siihen liittyvät tiedot voit poistaa itse <a href="/tili">tilisivulla</a>.</p>
				<p>Lähetä pyynnöt osoitteeseen <a href="mailto:hello@aapelix.dev">hello@aapelix.dev</a>. Vastaamme kuukauden kuluessa. Jos katsot, että tietojasi käsitellään lainvastaisesti, voit tehdä valituksen <a href="https://tietosuoja.fi">tietosuojavaltuutetun toimistolle</a>.</p>
			</section>
			<section>
				<h2>Muutokset</h2>
				<p>Päivitämme selostetta, kun käsittely muuttuu. Viimeksi päivitetty 27.12.2026.</p>
			</section>
		</article>
	),
};
