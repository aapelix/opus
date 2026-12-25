/** The button at the foot of each page that switches between light and dark. */

import { $ } from "./dom.ts";

$("#theme").onclick = () => {
	const { dataset } = document.documentElement;
	dataset.theme = dataset.theme === "dark" ? "light" : "dark";
	try {
		localStorage.setItem("theme", dataset.theme);
	} catch {}
};
