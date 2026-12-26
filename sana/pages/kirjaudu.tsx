import type { Page } from "./page.ts";

export const kirjaudu: Page<{ note: string; email: string }> = {
	title: "Kirjaudu – aaropus",
	path: "/tili",
	noindex: true,
	css: "account",
	main: ({ note, email }) => (
		<section class="account">
			<h1>Kirjaudu</h1>
			<p>Kirjoita sähköpostiosoitteesi, niin lähetämme siihen koodin. Salasanaa ei tarvita, ja tili luodaan, jos sinulla ei vielä ole sellaista.</p>
			<p role="status" class="notice">{note}</p>
			<form method="post" action="/tili">
				<label for="email">Sähköpostiosoite</label>{" "}
				<input id="email" name="email" type="email" value={email} autocomplete="email" autocapitalize="off" spellcheck={false} maxlength={254} required autofocus />{" "}
				<button type="submit">Lähetä koodi</button>
			</form>
			<p class="fine">Käytämme osoitetta vain kirjautumiseen ja tiliäsi tai tilaustasi koskeviin ilmoituksiin, emme markkinointiin. Lue <a href="/tietosuoja">tietosuojaseloste</a> ja <a href="/ehdot">käyttöehdot</a>.</p>
		</section>
	),
};
