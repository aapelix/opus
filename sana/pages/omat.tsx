import script from "../web/ts/omat.ts" with { type: "file" };
import type { Page } from "./page.ts";
import type { Styles } from "./style.ts";

const STYLES: Styles = {
	".mine h2": { display: "flex", alignItems: "center", gap: "0.5rem" },
	".mine h2 .chip": { fontSize: "var(--text-sm)" },
	".list": { marginBlock: "0.5rem 1rem" },
	".list:empty::before": { content: "attr(data-empty)", color: "var(--muted)" },
	".list li": {
		display: "flex",
		alignItems: "center",
		gap: "0.75rem",
		paddingBlock: "0.375rem",
		borderBottom: "1px solid var(--line)",
	},
	".list a": { fontSize: "var(--text-lg)", overflowWrap: "anywhere" },
	".list small": { marginLeft: "auto", whiteSpace: "nowrap" },
	".page .list .drop": {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: "2rem",
		height: "2rem",
		padding: 0,
		borderWidth: 0,
		fontSize: "var(--text-xl)",
		lineHeight: 1,
	},
	".actions": { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem 1.25rem", marginTop: "1rem" },
	".page button:disabled": { opacity: 0.4, cursor: "default", pointerEvents: "none" },
};

export const omat: Page = {
	title: "Omat sanat – aaropus",
	path: "/omat",
	noindex: true,
	styles: [STYLES],
	script,
	main: () => (
		<section class="mine">
			<h1>Omat sanat</h1>
			<p id="local">Tallentamasi sanat ja katsomiesi sanojen historia pysyvät tässä selaimessa. <a href="/tili">Kirjaudu</a>, niin ne kulkevat mukanasi laitteelta toiselle.</p>
			<p id="synced" hidden>Sanat tallentuvat myös tilillesi, joten ne näkyvät kaikilla laitteilla, joilla olet kirjautunut.</p>
			<h2>Tallennetut <span class="chip" id="saved-count" /></h2>
			<ul id="saved" class="list" data-empty="Et ole vielä tallentanut sanoja. Tallenna sana sen sivulta tähdellä." />
			<h2>Historia</h2>
			<ul id="history" class="list" data-empty="Katsomasi sanat näkyvät tässä." />
			<div class="actions">
				<label class="check"><input type="checkbox" id="keep" checked /> Pidä historiaa</label>{" "}
				<button type="button" id="clear">Tyhjennä historia</button>
			</div>
		</section>
	),
};
