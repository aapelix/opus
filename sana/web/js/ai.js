// The day's AI allowance, shared by every AI tool. A signed-in user sees how
// much of it they have used, in percent; an "ai" event says it changed.
const ai = { plus: false, used: 0 };
const aiCount = el("count");

function counted(got) {
	if (!Number.isFinite(got?.used)) return;
	Object.assign(ai, { plus: Boolean(got.plus), used: got.used });
	aiCount.textContent = `Käyttö tänään ${ai.used} %`;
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
	else if (told.out !== "user") where.replaceChildren("Kirjautumattomien yhteinen käyttö on tältä päivältä loppu. ", tili("Kirjaudu sisään"), ", niin saat omasi.");
	else if (told.plus) where.textContent = "Päivän käyttösi on täynnä. Se nollautuu yöllä.";
	else where.replaceChildren("Päivän käyttösi on täynnä. Se nollautuu yöllä, tai saat ", tili("Plussalla"), " enemmän.");
	counted(told);
	return true;
}

countAI();
