/** The contents of a word's page, beside it: a line with the name of each heading, lit along those with something on the screen. */

import { $, $$, make } from "./dom.ts";

const word = $(".word");
const heads = $$(":scope > section > :is(h2, h3)", word);

const links = heads.map((h, i) => {
	h.id = `osa-${i + 1}`;
	return make("a", { href: `#${h.id}`, className: h.localName }, make("span", {}, h.firstChild!.textContent!.trim()));
});

function light(): void {
	// Where a heading lands when its link is followed, just below the bar.
	const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + 1;
	const tops = heads.map((h) => h.getBoundingClientRect().top);
	tops.push(word.getBoundingClientRect().bottom);
	links.forEach((a, i) => a.classList.toggle("on", tops[i] < innerHeight && tops[i + 1] > top));
}

word.before(make("nav", { className: "toc", ariaLabel: "Sivun sisältö" }, ...links));
window.addEventListener("scroll", light, { passive: true });
window.addEventListener("resize", light);
// Opening more examples or another tab moves the headings without a scroll.
new ResizeObserver(light).observe(word);
