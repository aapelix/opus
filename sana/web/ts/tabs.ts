import { $$, within } from "./dom.ts";

for (const group of $$(".tabs")) {
	const tabs = $$("[role=tab]", group);
	const panels = $$("[role=tabpanel]", group);
	const pick = (n: number) =>
		tabs.forEach((t, i) => {
			t.ariaSelected = `${i === n}`;
			t.tabIndex = i === n ? 0 : -1;
			panels[i].hidden = i !== n;
		});
	tabs.forEach((t, i) => {
		t.onclick = () => pick(i);
		t.onkeydown = (e) => {
			const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
			if (to === undefined) return;
			e.preventDefault();
			const n = (to + tabs.length) % tabs.length;
			pick(n);
			tabs[n].focus();
		};
	});
}

document.querySelector("[data-submit]")?.addEventListener("change", (e) => within<HTMLFormElement>(e, "form")!.requestSubmit());
