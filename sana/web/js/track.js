function track() {
	if (location.hostname === "localhost") return;
	const s = document.createElement("script");
	s.src = "https://j.aapelix.dev/static/array.js";
	s.async = true;
	s.onload = () =>
		posthog.init("phc_Cgm8mfeQJYpXGgQk8VqJQZnFBaHXoCUr9EsyXwmqBKDz", {
			cookieless_mode: "always",
			api_host: "https://j.aapelix.dev",
			defaults: "2026-08-30"
		});
	document.head.append(s);
}
const later = () => (window.requestIdleCallback ?? setTimeout)(track);
const loaded = () =>
	document.readyState === "complete"
		? later()
		: addEventListener("load", later, { once: true });
if (document.prerendering)
	document.addEventListener("prerenderingchange", loaded, { once: true });
else loaded();
