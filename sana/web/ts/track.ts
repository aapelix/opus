/** Counts visitors with PostHog. It gets only the view of a page, as its own script would send it, which is over 100 KB. */

import { onceShown } from "./dom.ts";

const BOT = /bot|crawl|spider|headless|lighthouse/i;

function track(): void {
	const { hostname, host, href, pathname } = location;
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
		$referrer: document.referrer || "$direct",
		$referring_domain: document.referrer ? new URL(document.referrer).host : "$direct",
		title: document.title,
	};
	const batch = [{ event: "$pageview", properties }];
	navigator.sendBeacon("https://j.aapelix.dev/e/", JSON.stringify({ api_key: "phc_Cgm8mfeQJYpXGgQk8VqJQZnFBaHXoCUr9EsyXwmqBKDz", batch }));
}

onceShown(track);
