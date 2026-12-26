import type { Page, Site } from "./page.ts";

export const etusivu: Page<{ site: Site }> = {
	title: "aaropus",
	description: "Suomen kielen sanakirja: sanojen merkitykset, taivutus, alkuperä, esimerkit ja riimit.",
	path: "/",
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
			</footer>
		</>
	),
};
