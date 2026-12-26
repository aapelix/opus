import type { Styles } from "./style.ts";

export const REPORT: Styles = {
	".report": { marginTop: "3rem" },
	".report form": { display: "grid", justifyItems: "start", marginTop: "0.75rem" },
	".report label": { fontWeight: 700, marginBottom: "0.25rem" },
	".report textarea": { width: "100%", resize: "vertical" },
};

export const Virhe = () => (
	<details class="report" id="report" hidden>
		<summary>Ilmoita virheestä</summary>
		<form>
			<label for="wrong">Mikä sivulla on väärin?</label>
			<textarea id="wrong" rows={4} maxlength={2000} required />
			<p class="note">Viesti menee sähköpostina ylläpitäjälle. Jos haluat vastauksen, kirjoita mukaan sähköpostiosoitteesi. <a href="/tietosuoja">Tietosuoja</a></p>
			<button type="submit">Lähetä</button>
		</form>
		<p role="status" />
	</details>
);
