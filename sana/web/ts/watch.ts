/** Tells of each page: that it was seen, for how long, how fast it was and what broke on it. */

import { event, type Place } from "./event.ts";

const ERRORS_MAX = 5;

/** Entry has what is read of the entries, some of which lib.dom.d.ts does not know. */
type Entry = PerformanceEntry & { activationStart?: number; value?: number; hadRecentInput?: boolean; interactionId?: number };

/** watch starts when the page is shown. place gives its address, and referrer the one before, if not all of them may be told. */
export function watch(place: () => Place = () => location, referrer = document.referrer): void {
	event("$pageview", { $referrer: referrer || "$direct", $referring_domain: referrer ? new URL(referrer).host : "$direct" }, place());
	leaving(place);
	speed(place);
	broken(place);
}

function leaving(place: () => Place): void {
	let since = performance.now();
	// A page may come back from the history, and be left again.
	window.addEventListener("pageshow", (e) => e.persisted && (since = performance.now()));
	window.addEventListener("pagehide", () => {
		const at = place();
		event("$pageleave", { $prev_pageview_pathname: at.pathname, $prev_pageview_duration: (performance.now() - since) / 1000 }, at);
	});
}

/**
 * speed measures the web vitals, and tells them when the page is first hidden:
 * when it showed something (FCP) and its largest part (LCP), how much it moved
 * (CLS), and how long the slowest answer to a click or key took (INP).
 */
function speed(place: () => Place): void {
	// A page opened in the background is not slow, only waiting.
	if (document.hidden) return;
	const [page] = performance.getEntriesByType("navigation") as Entry[];
	const since = ({ startTime }: Entry) => Math.max(0, startTime - (page?.activationStart ?? 0));
	const all: Record<string, number> = {};
	const see = (type: string, name: string, each: (e: Entry) => void, least?: number) => {
		if (!PerformanceObserver.supportedEntryTypes.includes(type)) return () => {};
		if (least !== undefined) all[name] = least;
		const read = (entries: Entry[]) => entries.forEach(each);
		const observer = new PerformanceObserver((list) => read(list.getEntries()));
		observer.observe({ type, buffered: true, durationThreshold: 40 } as PerformanceObserverInit);
		return () => (read(observer.takeRecords()), observer.disconnect());
	};
	// Shifts less than a second apart count as one, for five seconds at most.
	let [sum, first, last] = [0, 0, 0];
	const shift = ({ startTime, value = 0, hadRecentInput }: Entry) => {
		if (hadRecentInput) return;
		if (startTime - last > 1000 || startTime - first > 5000) [sum, first] = [0, startTime];
		last = startTime;
		all.CLS = Math.max(all.CLS, (sum += value));
	};
	const answer = ({ interactionId, duration }: Entry) => interactionId && (all.INP = Math.max(all.INP ?? 0, duration));
	const ends = [
		see("paint", "FCP", (e) => e.name === "first-contentful-paint" && (all.FCP = since(e))),
		see("largest-contentful-paint", "LCP", (e) => (all.LCP = since(e))),
		see("layout-shift", "CLS", shift, 0),
		// The first answer is told of even if it was quick, and the others if they took 40 ms.
		see("first-input", "INP", answer),
		see("event", "INP", answer),
	];
	const end = () => {
		if (!document.hidden) return;
		document.removeEventListener("visibilitychange", end);
		for (const end of ends) end();
		event("$web_vitals", Object.fromEntries(Object.entries(all).map(([name, value]) => [`$web_vitals_${name}_value`, value])), place());
	};
	document.addEventListener("visibilitychange", end);
}

/** broken tells of errors that nothing caught, but not of those of extensions. */
function broken(place: () => Place): void {
	let left = ERRORS_MAX;
	const tell = (error: unknown) => {
		if (!(error instanceof Error) || !error.stack?.includes(`${location.origin}/a/`) || left-- <= 0) return;
		const [type, value] = [error.name, error.message.slice(0, 200)];
		const mechanism = { handled: false, synthetic: false };
		// The names of the scripts change with each version, so an error is known by what it says.
		event("$exception", { $exception_list: [{ type, value, mechanism }], $exception_fingerprint: `${type}: ${value}`, $exception_level: "error", stack: error.stack.slice(0, 2000) }, place());
	};
	window.addEventListener("error", (e) => tell(e.error));
	window.addEventListener("unhandledrejection", (e) => tell(e.reason));
}
