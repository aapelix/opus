import script from "../web/ts/random.ts" with { type: "file" };
import { WRITING } from "./look.ts";
import type { Page } from "./page.ts";
import { WORDS } from "./sanat.tsx";
import type { Styles } from "./style.ts";

export const DRAWN: Styles = {
	".page .drawn": { marginTop: "1.5rem", padding: 0, listStyle: "none" },
	".page .drawn li": {
		margin: 0,
		paddingBlock: "0.625rem",
		borderBottom: "1px solid var(--line)",
		fontSize: "var(--text-xl)",
		fontWeight: 700,
		overflowWrap: "anywhere",
	},
	".page .drawn p": { margin: 0, fontSize: "var(--text-base)", fontWeight: 400, color: "var(--muted)" },
	".page .sentence": {
		minHeight: "8rem",
		marginBlock: "1.5rem",
		fontSize: "clamp(1.375rem, 6vw, 2.25rem)",
		fontWeight: 700,
		lineHeight: 1.35,
		overflowWrap: "break-word",
	},
	"#old li": { marginBlock: "0.5rem" },
};

export const arpoja: Page = {
	title: "Arpoja – aaropus",
	description: "Arvo satunnaisia suomen sanoja: substantiiveja, adjektiiveja, verbejä, etunimiä, sukunimiä tai kuntia.",
	path: "/arpoja",
	styles: [WRITING, WORDS, DRAWN],
	script,
	main: () => (
		<section class="explore">
			<h1>Arpoja</h1>
			<nav aria-label="Mitä arvotaan" class="pills">
				<a href="/arpoja" aria-current="page">Sanoja</a>{" "}
				<a href="/arpoja/lause" aria-current="false">Lause</a>
			</nav>
			<p>Arvo sanoja nimeksi, peliin tai muuten vain.</p>
			<form id="pick" data-from="/api/sanoja" aria-label="Mitä arvotaan">
				<div class="row">
					<label>
						Sanaluokka{" "}
						<select name="luokka">
							<option value="">mikä vain</option>{" "}
							<option>substantiivi</option>{" "}
							<option>adjektiivi</option>{" "}
							<option>verbi</option>{" "}
							<option>adverbi</option>{" "}
							<option>pronomini</option>{" "}
							<option>numeraali</option>{" "}
							<option>interjektio</option>{" "}
							<option value="nainen">naisen nimi</option>{" "}
							<option value="mies">miehen nimi</option>{" "}
							<option>sukunimi</option>{" "}
							<option>kunta</option>
						</select>
					</label>{" "}
					<label>
						Montako{" "}
						<select name="n">
							<option>1</option>{" "}
							<option selected>5</option>{" "}
							<option>10</option>{" "}
							<option>20</option>{" "}
							<option>50</option>
						</select>
					</label>{" "}
					<label class="check"><input name="harvinaisia" type="checkbox" value="1" /> Harvinaisiakin</label>
				</div>
				<div class="actions">
					<button type="submit">Arvo uudet</button>{" "}
					<button type="button" id="copy">Kopioi</button>
					<p role="status" id="status" />
				</div>
			</form>
			<noscript><p>Arpoja tarvitsee JavaScriptin.</p></noscript>
			<p class="sr-only" role="status" id="aloud" />
			<ul id="out" class="drawn" aria-label="Arvotut sanat" />
		</section>
	),
};
