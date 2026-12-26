import type { Page } from "./page.ts";

export const puuttuu: Page = {
	title: "Ou nou – aaropus",
	noindex: true,
	main: () => (
		<>
			<h1>Tätä sivua ei ole</h1>
			<p>Osoite lienee vanha tai kirjoitettu väärin. Hae sanaa ylhäältä tai palaa <a href="/">etusivulle</a>.</p>
		</>
	),
};

/** NoSearch is shown before anything is searched for. */
export const NoSearch = () => (
	<section aria-labelledby="results-title">
		<h1 id="results-title">Haku</h1>
		<p>Haes ny jotai ees.</p>
	</section>
);
