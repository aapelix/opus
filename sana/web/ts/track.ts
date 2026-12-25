import { make, onceShown } from "./dom.ts";

declare const posthog: { init(key: string, options: Record<string, string>): void };

function track() {
	if (location.hostname === "localhost") return;
	const onload = () =>
		posthog.init("phc_Cgm8mfeQJYpXGgQk8VqJQZnFBaHXoCUr9EsyXwmqBKDz", {
			cookieless_mode: "always",
			api_host: "https://j.aapelix.dev",
			defaults: "2026-08-30",
		});
	document.head.append(make("script", { src: "https://j.aapelix.dev/static/array.js", async: true, onload }));
}

const later = () => (window.requestIdleCallback ?? setTimeout)(track);
onceShown(() => (document.readyState === "complete" ? later() : addEventListener("load", later, { once: true })));
