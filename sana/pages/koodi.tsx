import { ACCOUNT } from "./kirjaudu.tsx";
import type { Page } from "./page.ts";

export const koodi: Page<{ note: string; email: string }> = {
	title: "Koodi – aaropus",
	path: "/tili",
	noindex: true,
	styles: [ACCOUNT],
	main: ({ note, email }) => (
		<section class="account">
			<h1>Tarkista sähköpostisi</h1>
			<p role="status" class="notice">{note}</p>
			<p>Lähetimme osoitteeseen <b>{email}</b> koodin, joka on voimassa 15 minuuttia. Kirjoita se tähän.</p>
			<form method="post" action="/tili/koodi">
				<label for="code">Koodi</label>{" "}
				<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength={12} spellcheck={false} required autofocus />{" "}
				<button type="submit">Kirjaudu</button>
			</form>
			<p class="fine">Väärä osoite tai ei koodia? <a href="/tili">Aloita alusta</a>.</p>
		</section>
	),
};
