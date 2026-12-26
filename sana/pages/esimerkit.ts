import type { Meta } from "./page.ts";
import type { Styles } from "./style.ts";

const STYLES: Styles = {
	".filter": { display: "flex", flexWrap: "wrap", gap: "0.5rem" },
	".filter input": { flex: "1 1 14rem", minWidth: 0 },
	".hint": { fontSize: "var(--text-sm)", color: "var(--muted)" },
	".count": { fontSize: "0.8em", opacity: 0.6, marginLeft: "0.25rem" },
	".finds li": { paddingBlock: "1rem", borderBottom: "1px solid var(--line)" },
	".finds p": { marginBlock: "0.125rem" },
	".finds .text": { fontSize: "var(--text-lg)" },
	".finds .gloss": { color: "var(--muted)" },
	".finds .by": { display: "flex", flexWrap: "wrap", gap: "0 1rem", fontSize: "var(--text-sm)", color: "var(--muted)" },
	".by > a:first-child": { color: "var(--fg)" },
	".pager": {
		display: "grid",
		gridTemplateColumns: "1fr auto 1fr",
		alignItems: "center",
		gap: "1rem",
		marginTop: "2rem",
		whiteSpace: "nowrap",
	},
	".pager span": { color: "var(--muted)", fontSize: "var(--text-sm)" },
	".pager div:last-child": { textAlign: "end" },
};

/** esimerkit has its content from the engine. */
export const esimerkit: Meta = { title: "Esimerkit ja sanonnat – aaropus", path: "/esimerkit", styles: [STYLES] };
