// The contents of a word's page, beside it: a line with the name of each
// heading, lit along those with something on the screen.
const word = document.querySelector(".word");
const heads = [...word.querySelectorAll(":scope > section > :is(h2, h3)")];
const nav = document.createElement("nav");
nav.className = "toc";
nav.setAttribute("aria-label", "Sivun sisältö");

const links = heads.map((h, i) => {
	h.id = `osa-${i + 1}`;
	const a = document.createElement("a");
	a.href = `#${h.id}`;
	a.className = h.localName;
	const name = document.createElement("span");
	name.textContent = h.firstChild.textContent.trim();
	a.append(name);
	return a;
});

function light() {
	// Where a heading lands when its link is followed, just below the bar.
	const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + 1;
	const tops = heads.map((h) => h.getBoundingClientRect().top);
	tops.push(word.getBoundingClientRect().bottom);
	links.forEach((a, i) => a.classList.toggle("on", tops[i] < innerHeight && tops[i + 1] > top));
}

nav.append(...links);
word.before(nav);
addEventListener("scroll", light, { passive: true });
addEventListener("resize", light);
// Opening more examples or another tab moves the headings without a scroll.
new ResizeObserver(light).observe(word);
