/** Tells PostHog what happens on a page, as its own script would, which is over 100 KB. */

const TO = "https://j.aapelix.dev/e/";
const KEY = "phc_Cgm8mfeQJYpXGgQk8VqJQZnFBaHXoCUr9EsyXwmqBKDz";
const BOT = /bot|crawl|spider|headless|lighthouse/i;

export type Properties = Record<string, unknown>;

/** Place is a page as PostHog is told of it. */
export type Place = Pick<Location, "href" | "pathname">;

/** event sends something that happened. What a user writes in a tool must never be in it. */
export function event(name: string, more: Properties = {}, { href, pathname }: Place = location): void {
	const { hostname, host } = location;
	const { userAgent, webdriver } = navigator;
	if (hostname === "localhost" || webdriver || BOT.test(userAgent)) return;
	const properties = {
		// PostHog tells visitors of a day apart by these and the IP address, so that nothing is kept in the browser.
		distinct_id: "$posthog_cookieless",
		$cookieless_mode: true,
		$raw_user_agent: userAgent,
		$host: host,
		$timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		$process_person_profile: false,
		$current_url: href,
		$pathname: pathname,
		// The pages of all words are one here, as there are too many to list.
		page: pathname.replace(/^\/w\/.+/, "/w/*"),
		title: document.title,
		...more,
	};
	navigator.sendBeacon(TO, JSON.stringify({ api_key: KEY, batch: [{ event: name, properties }] }));
}
