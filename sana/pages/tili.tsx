import type { ComponentChildren } from "preact";
import { ACCOUNT } from "./kirjaudu.tsx";
import type { Page } from "./page.ts";

export const tili: Page<{ note: string; email: string; used: string; plan: ComponentChildren }> = {
	title: "Tili – aaropus",
	path: "/tili",
	noindex: true,
	styles: [ACCOUNT],
	main: ({ note, email, used, plan }) => (
		<section class="account">
			<h1>Tili</h1>
			<p role="status" class="notice">{note}</p>
			<p>Olet kirjautunut osoitteella <b>{email}</b>.</p>
			<form method="post" action="/tili/ulos" class="row" id="leave">
				<button type="submit">Kirjaudu ulos</button>{" "}
				<button type="submit" name="kaikki" value="1">Kirjaudu ulos kaikilta laitteilta</button>
			</form>
			<h2>Omat sanat</h2>
			<p data-tili="">Tallentamasi sanat ja katsomiesi sanojen historia tallentuvat tilillesi, joten ne kulkevat mukanasi laitteelta toiselle. <a href="/omat">Näytä omat sanat</a></p>
			<h2>Käyttö</h2>
			<p>Olet käyttänyt tänään <b>{used} %</b> päivän tekoälykäytöstäsi. Kaikki tekoälytyökalut käyttävät samaa määrää, ja pyyntö vie siitä sen verran kuin sen laskenta oikeasti vaatii, joten lyhyt käännös vie vähemmän kuin pitkä. Käyttö nollautuu joka yö.</p>
			<progress max={100} value={used} aria-hidden={true} />
			<h2>Plus</h2>
			{plan}
			<h2>Poista tili</h2>
			<p>Tili, sähköpostiosoitteesi ja tilille tallennetut sanat ja pelipäivät poistetaan heti, ja mahdollinen Plus-tilaus perutaan. Tätä ei voi perua.</p>
			<form method="post" action="/tili/poista" id="remove">
				<label class="check"><input type="checkbox" name="varma" value="1" required /> Haluan poistaa tilini</label>{" "}
				<button type="submit">Poista tili</button>
			</form>
		</section>
	),
};
