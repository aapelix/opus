const out = el('out');
const go = el('go');
const pills = [...document.querySelectorAll('[data-to]')];
const ABROAD = 'sana-kohde';
const NAMES = { fi: 'suomeksi', en: 'englanniksi', sv: 'ruotsiksi' };
const HINTS = {
	fi: 'ja ei mä sä että kun mut mutta joo nyt oon olen oot olet tää tämä mitä kyllä vaan vain niin ku sit sitten jos minä sinä hän me te he oli olla voi voisitko kiitos moi hei ihan tosi siis vielä myös',
	sv: 'och jag det är inte att vi du han hon som för med ska har på så nu kan till vad hur men eller mig dig hej tack också bara när',
	en: 'the and is you i to it that of in for my me be im i’m i\'m can just if not are was have will your what this with so do'
};
const words = Object.fromEntries(Object.entries(HINTS).map(([k, v]) => [k, new Set(v.split(' '))]));
let to;
let chosen = false;
let shown = '';
let request;

function guess(text) {
	const score = { fi: 0, sv: 0, en: 0 };
	for (const w of text.toLowerCase().match(/[\p{L}'’]+/gu) ?? []) {
		for (const k in words) if (words[k].has(w)) score[k] += 2;
		if (/(aa|ee|ii|oo|uu|yy|ää|öö)/.test(w) || /[äö]/.test(w)) score.fi += 1;
		if (/å/.test(w)) score.sv += 3;
	}
	const best = Object.keys(score).reduce((a, b) => (score[b] > score[a] ? b : a));
	return score[best] ? best : '';
}

function abroad() {
	try {
		return localStorage.getItem(ABROAD) === 'sv' ? 'sv' : 'en';
	} catch {
		return 'en';
	}
}

function pick(lang) {
	to = lang;
	out.lang = lang;
	for (const p of pills) p.setAttribute('aria-checked', p.dataset.to === lang);
	go.textContent = `Käännä ${NAMES[lang]}`;
}

function follow() {
	if (!area.value.trim()) chosen = false;
	if (chosen) return;
	const from = guess(area.value);
	pick(from === 'fi' ? abroad() : from ? 'fi' : (to ?? abroad()));
}

function used({ out, plus }) {
	const link = (text) => Object.assign(document.createElement('a'), { href: '/tili', textContent: text });
	if (out !== 'user') status.replaceChildren('Päivän yhteiset käännökset on käytetty. ', link('Kirjaudu sisään'), ', niin saat omat.');
	else if (plus) status.textContent = 'Olet käyttänyt tämän päivän käännöksesi. Uusia saat huomenna.';
	else status.replaceChildren('Olet käyttänyt tämän päivän käännöksesi. Uusia saat huomenna, tai ', link('Plussalla'), ' enemmän.');
}

async function translate() {
	const text = area.value.trim();
	if (!text) {
		status.textContent = 'Kirjoita ensin jotain käännettävää.';
		return;
	}
	request?.abort();
	request = new AbortController();
	out.setAttribute('aria-busy', true);
	status.textContent = 'Käännetään…';
	try {
		const told = await (await post('/api/translate', { text, to }, request.signal)).json();
		shown = told.text;
		out.textContent = shown;
		status.textContent = '';
	} catch (error) {
		if (error.name === 'AbortError') return;
		const told = await error.res?.json().catch(() => ({}));
		if (told?.error === 'used') used(told);
		else status.textContent = /HTTP 429/.test(error.message) ? 'Liikaa käännöksiä kerralla. Odota hetki.' : /HTTP 413/.test(error.message) ? 'Teksti on liian pitkä.' : 'Käännös ei juuri nyt onnistunut.';
		console.error('Could not translate the text.', error);
	} finally {
		out.removeAttribute('aria-busy');
	}
}

for (const p of pills) {
	p.onclick = () => {
		chosen = true;
		pick(p.dataset.to);
		if (to !== 'fi') {
			try {
				localStorage.setItem(ABROAD, to);
			} catch {}
		}
		if (shown && area.value.trim()) translate();
	};
}

area.oninput = () => {
	keep();
	follow();
};
area.onkeydown = (e) => {
	if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
		e.preventDefault();
		translate();
	}
};
go.onclick = translate;
el('copy').onclick = () => copy(shown);
follow();
