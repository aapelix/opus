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
