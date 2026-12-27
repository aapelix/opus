import { Version } from "./foot.tsx";
import type { Page, Site } from "./page.ts";
import type { Styles } from "./style.ts";

/** Plain links in the middle of the screen, in groups. The line below them tells of the one pointed at. */
const STYLES: Styles = {
	".home": { display: "flex", flex: 1, flexDirection: "column", alignItems: "center", outline: "none" },
	".home nav": {
		position: "relative",
		width: "16rem",
		marginBlock: "auto",
		paddingBlock: "1.5rem 3rem",
		textAlign: "center",
	},
	".home h1 img": { width: "5rem", height: "5rem", marginInline: "auto" },
	".home ul": { marginTop: "1.5rem" },
	".home nav a": { display: "block", paddingBlock: "0.25rem", fontSize: "var(--text-xl)", textUnderlineOffset: "4px" },
	".home nav a:focus-visible": { outline: "2px solid", outlineOffset: "-2px", borderRadius: "var(--r-sm)" },
	".motto, .home .about": {
		position: "absolute",
		inset: "auto 0 0",
		fontSize: "var(--text-sm)",
		color: "var(--muted)",
		pointerEvents: "none",
		transition: "opacity 150ms ease",
	},
	".home .about": { opacity: 0 },
	".home a:is(:hover, :focus-visible) .about, .home .about.due": { opacity: 1 },
	".home .about.due": { pointerEvents: "auto" },
	".home nav:has(a:is(:hover, :focus-visible), .due) .motto, .home nav:has(a:focus-visible) a:not(:hover, :focus-visible) .about, .home nav:has(a:hover) a:not(:hover) .about": {
		opacity: 0,
	},
	".home .foot": { alignSelf: "stretch", justifyContent: "center" },
	".home .version": { marginLeft: 0 },
	"@media (hover: hover)": {
		".home nav a:hover": { textDecoration: "underline", textDecorationThickness: "2px" },
	},
};

export const etusivu: Page<{ site: Site }> = {
	title: "aaropus",
	description: "Suomen kielen sanakirja: sanojen merkitykset, taivutus, alkuperä, esimerkit ja riimit.",
	path: "/",
	styles: [STYLES],
	isHome: true,
	main: ({ site }) => (
		<>
			<nav aria-label="Päävalikko">
				<h1><img alt="aaropus" src={site.path("logo.png")} width={229} height={229} /></h1>
				<ul>
					<li>
						<a href="/s">Haku <span class="about">Hae mitäpi huvittaa</span></a>
					</li>
					<li>
						<a href="/sanat">Sanat <span class="about">Vielä parempi haku</span></a>
					</li>
					<li>
						<a href="/esimerkit">Esimerkit <span class="about">Lauseita ja sanontoja</span></a>
					</li>
					<li>
						<a href="/tilastot">Tilastoja <span class="about">Lukuja suomen sanoista</span></a>
					</li>
				</ul>
				<ul>
					<li>
						<a href="/oikoluku">Oikoluku <span class="about">Tarkista oletko hullu</span></a>
					</li>
					<li>
						<a href="/muokkaus">Muokkaus <span class="about">Sano se toisin</span></a>
					</li>
					<li>
						<a href="/kaannos">Käännös <span class="about">Viesti toiselle kielelle</span></a>
					</li>
					<li>
						<a href="/tyhmennys">Tyhmennys <span class="about">Tekstistä tyhmempi</span></a>
					</li>
				</ul>
				<ul>
					<li>
						<a href="/arpoja">Arpoja <span class="about">Satunnaisia sanoja ja lauseita</span></a>
					</li>
					<li>
						<a href="/pahkina">Pähkinä <span class="about">Päivittäinen purtavasi</span></a>
					</li>
					<li>
						<a href="https://p.aapelix.dev">Kekkerit <span class="about">Seurapelejä kaverien kanssa</span></a>
					</li>
				</ul>
				<p class="motto">Suomen kielen sanakirja</p>
			</nav>
			<div itemscope itemtype="https://schema.org/WebSite" hidden>
				<meta itemprop="name" content="aaropus" />
				<meta itemprop="description" content="Suomen kielen sanakirja" />
				<meta itemprop="inLanguage" content="fi" />
				<link itemprop="url" href={`${site.host}/`} />
			</div>
			<footer class="foot">
				<a href="/omat">Omat sanat</a>
				<a href="/tili">Tili</a>
				<a href="/tietoa">Tietoa</a>
				<a href="https://github.com/aapelix/opus">GitHub</a>
				<button type="button" id="theme">
					<span class="dark">Tumma tila</span>
					<span class="light">Vaalea tila</span>
				</button>
				<Version site={site} />
			</footer>
		</>
	),
};
