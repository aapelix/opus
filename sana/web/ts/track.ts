/** Tells of the pages of the dictionary, of searches that find nothing, and of how Plus is bought. */

import { onceShown } from "./dom.ts";
import { event } from "./event.ts";
import { watch } from "./watch.ts";

const BOUGHT = "?tilattu"; // as in cloudflare/site/billing.ts

/** missed tells of a search without results, as engine/src/pages.ts shows it. */
function missed(): void {
	const results = document.querySelector('[aria-labelledby="results-title"]');
	if (!results || results.querySelector('[aria-label="Hakutulokset"], .parts')) return;
	const query = results.querySelector("h1")!.textContent.slice(0, 100);
	event("search failed", { query, guesses: results.querySelectorAll('[aria-label="Ehdotukset"] > li').length });
}

function buying(): void {
	const form = document.querySelector<HTMLFormElement>('form[action="/tili/tilaa"]');
	form?.addEventListener("submit", (e) => event("checkout started", { period: (e.submitter as HTMLButtonElement | null)?.value === "v" ? "year" : "month" }));
	if (location.pathname !== "/tili" || location.search !== BOUGHT) return;
	event("plus bought");
	// A reload is not another purchase.
	history.replaceState(null, "", "/tili");
}

onceShown(() => {
	watch();
	missed();
	buying();
});
