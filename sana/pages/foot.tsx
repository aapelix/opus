import type { Styles } from "./style.ts";

export const FOOT: Styles = {
	".foot :focus-visible": { outline: "2px solid", outlineOffset: "2px" },
	".foot": {
		display: "flex",
		flexWrap: "wrap",
		gap: "0 1rem",
		padding: "1.5rem max(1.5rem, 50% - var(--width) / 2 + 1.5rem)",
		fontSize: "var(--text-sm)",
		color: "var(--muted)",
	},
	".foot :is(a, button)": { paddingBlock: "0.375rem", cursor: "pointer" },
	'.foot [aria-current="page"]': { color: "var(--fg)" },
	'[data-theme="dark"] .dark, [data-theme="light"] .light, :root:not([data-theme]) #theme': { display: "none" },
	"@media (hover: hover)": {
		".foot :is(a, button):hover": { color: "var(--fg)" },
	},
};

const LINKS = { "/omat": "Omat sanat", "/tili": "Tili", "/tietoa": "Tietoa" };

export const Foot = ({ path }: { path?: string }) => (
	<footer class="foot">
		<a href="/">Etusivu</a>
		{Object.entries(LINKS).map(([to, name]) => <a href={to} aria-current={to === path ? "page" : "false"}>{name}</a>)}
		<button type="button" id="theme">
			<span class="dark">Tumma tila</span>
			<span class="light">Vaalea tila</span>
		</button>
	</footer>
);
