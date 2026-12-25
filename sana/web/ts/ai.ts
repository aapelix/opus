/**
 * The day's AI allowance, shared by every AI tool. A signed-in user sees how
 * much of it they have used, in percent; an "ai" event says it changed.
 */

import type { Allowance } from "../../../cloudflare/site/api.ts";
import { el, make } from "./dom.ts";
import { status } from "./write.ts";

export const ai = { plus: false, used: 0 };
const count = el("count");

export function counted(got?: Allowance): void {
	if (!Number.isFinite(got?.used)) return;
	Object.assign(ai, { plus: Boolean(got!.plus), used: got!.used });
	count.textContent = `Käyttö tänään ${ai.used} %`;
	dispatchEvent(new Event("ai"));
}

export const tili = (text: string) => make("a", { href: "/tili" }, text);

/** refused tells why the server would not answer an AI request, and says whether it did. */
export function refused(told?: Allowance): boolean {
	if (told?.error !== "used") return false;
	if (told.out !== "user") status.replaceChildren("Kirjautumattomien yhteinen käyttö on tältä päivältä loppu. ", tili("Kirjaudu sisään"), ", niin saat omasi.");
	else if (told.plus) status.textContent = "Päivän käyttösi on täynnä. Se nollautuu yöllä.";
	else status.replaceChildren("Päivän käyttösi on täynnä. Se nollautuu yöllä, tai saat ", tili("Plussalla"), " enemmän.");
	counted(told);
	return true;
}

/** countAI asks for the allowance, once a page is ready to hear of it. */
export async function countAI(): Promise<void> {
	try {
		const res = await fetch("/api/ai");
		if (res.ok) counted(await res.json());
	} catch (error) {
		console.error("Could not load the AI allowance.", error);
	}
}
