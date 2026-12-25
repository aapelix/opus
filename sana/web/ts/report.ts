/** The form under a word that tells of an error on its page. */

import { $, send } from "./dom.ts";

const report = $("#report");
const form = $<HTMLFormElement>("form", report);
const said = $("[role=status]", report);
const text = $<HTMLTextAreaElement>("textarea", form);
const go = $<HTMLButtonElement>("button", form);

form.onsubmit = async (e) => {
	e.preventDefault();
	if (!text.value.trim()) return text.focus();
	go.disabled = true;
	said.textContent = "Lähetetään…";
	const body = { word: $(".word h1").textContent, form: new URLSearchParams(location.search).get("muoto") ?? "", text: text.value };
	const status = await send("/api/virhe", body).then(
		(res) => res.status,
		(error) => console.error("Could not send the report.", error),
	);
	go.disabled = false;
	if (status === 200) {
		form.reset();
		said.textContent = "Kiitos! Viesti on lähetetty.";
	} else if (status === 429) said.textContent = "Viestejä on tullut liian monta. Yritä myöhemmin uudestaan.";
	else said.textContent = "Lähettäminen ei onnistunut. Yritä hetken päästä uudestaan.";
};
report.hidden = false;
