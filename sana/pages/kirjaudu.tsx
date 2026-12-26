import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

export const ACCOUNT: Styles = {
	".account form": { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem", marginBlock: "1rem" },
	".account label:not(.check)": { flexBasis: "100%", fontWeight: 600 },
	'.account input:not([type="checkbox"])': { flex: "1 1 16rem", maxWidth: "24rem" },
	"#code": { fontVariantNumeric: "tabular-nums", letterSpacing: "0.15em" },
	".account .notice": { padding: "0.5rem 0.875rem", border: "2px dashed var(--line)", borderRadius: "var(--r)" },
	".account .notice:empty": { display: "none" },
	".account .fine": { marginTop: "1.5rem", fontSize: "var(--text-sm)", color: "var(--muted)" },
	".account progress": {
		display: "block",
		width: "100%",
		maxWidth: "24rem",
		height: "0.75rem",
		appearance: "none",
		border: "2px solid",
		borderRadius: "var(--round)",
		background: "var(--bg)",
		overflow: "hidden",
	},
	".account progress::-webkit-progress-bar": { background: "var(--bg)" },
	".account progress::-webkit-progress-value": { background: "var(--fg)" },
	".account progress::-moz-progress-bar": { background: "var(--fg)" },
};

export const kirjaudu: Page<{ note: string; email: string }> = {
	title: "Kirjaudu – aaropus",
	path: "/tili",
	noindex: true,
	styles: [ACCOUNT],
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
