// The day's AI allowance, shared by every AI tool. A signed-in user sees how
// many of their uses they have used; an "ai" event says it changed.
const ai = { plus: false, used: 0, limit: 0 };
const aiCount = el("count");

function counted(got) {
	if (!Number.isFinite(got?.limit)) return;
	Object.assign(ai, { plus: Boolean(got.plus), used: got.used, limit: got.limit });
	aiCount.textContent = `Käytetty tänään ${ai.used} / ${ai.limit} tekoälykertaa.`;
	dispatchEvent(new Event("ai"));
}

async function countAI() {
	try {
		const res = await fetch("/api/ai");
		if (res.ok) counted(await res.json());
	} catch (error) {
		console.error("Could not load the AI allowance.", error);
	}
}

const tili = (text) => Object.assign(document.createElement("a"), { href: "/tili", textContent: text });

// refused tells in where why the server would not answer an AI request, and
// says whether it did.
function refused(told, where = status) {
	if (told?.error === "plus") where.replaceChildren("Tämä kuuluu ", tili("Plussaan"), ".");
	else if (told?.error !== "used") return false;
	else if (told.out !== "user") where.replaceChildren("Päivän yhteiset tekoälykerrat on käytetty. ", tili("Kirjaudu sisään"), ", niin saat omat.");
	else if (told.plus) where.textContent = "Olet käyttänyt tämän päivän tekoälykertasi. Uusia saat huomenna.";
	else where.replaceChildren("Olet käyttänyt tämän päivän tekoälykertasi. Uusia saat huomenna, tai ", tili("Plussalla"), " enemmän.");
	counted(told);
	return true;
}

countAI();
