const out = el('out');
const knobs = [...document.querySelectorAll('#style input')];
const SEEN = 'sana-seen';
const STYLE = 'sana-style';
let pieces = [];
let nodes = [];
let seen = [];
let timer;
let request;

try {
	seen = JSON.parse(localStorage.getItem(SEEN)) ?? [];
	const kept = JSON.parse(localStorage.getItem(STYLE)) ?? {};
	for (const k of knobs) k.value = kept[k.name] ?? 0;
	el('style').open = knobs.some((k) => k.value !== '0');
} catch {}

const style = () => Object.fromEntries(knobs.map((k) => [k.name, k.valueAsNumber]));

const shown = (p) => p.options[p.at] ?? p.text;

function compose(ps) {
	const words = ps.map(shown);
	const at = (i) => words[i] ?? '';
	const following = (i) => {
		let j = i + 1;
		while (j < words.length && !at(j)) j++;
		return j;
	};
	let trail = '';
	ps.forEach((p, i) => {
		if (at(i) || !p.options.length) {
			trail = (trail + at(i)).slice(-40);
			return;
		}
		let next = following(i);
		if (next >= words.length) return;
		if (!trail || /\s$/.test(trail)) {
			words[next] = at(next).trimStart();
			if (!at(next)) next = following(next);
		}
		if (next < words.length && (!trail.trim() || /[.!?…]["”)]?\s*$/.test(trail))) {
			words[next] = at(next).charAt(0).toUpperCase() + at(next).slice(1);
		}
	});
	return words;
}

function refresh() {
	compose(pieces).forEach((word, i) => {
		const p = pieces[i];
		nodes[i].textContent = p.options.length ? word || '＋' : word;
		if (p.options.length) nodes[i].toggleAttribute('data-original', p.at === p.options.length);
	});
}

function draw() {
	nodes = pieces.map((p) => {
		if (!p.options.length) return document.createTextNode('');
		const s = document.createElement('span');
		s.role = 'button';
		s.tabIndex = 0;
		s.title = p.text ? `Ilman vaihtoa: ${p.text}` : 'Lisäys';
		s.onclick = () => {
			p.at = (p.at + 1) % (p.options.length + 1);
			refresh();
		};
		s.onkeydown = (e) => {
			if (e.key !== 'Enter' && e.key !== ' ') return;
			e.preventDefault();
			s.onclick();
		};
		return s;
	});
	refresh();
	out.replaceChildren(...nodes);
}

function remember(told) {
	seen = [...new Set([...told, ...seen])].slice(0, 300);
	try {
		localStorage.setItem(SEEN, JSON.stringify(seen));
	} catch {}
}

function change(wait) {
	clearTimeout(timer);
	request?.abort();
	const text = area.value;
	if (!text.trim()) {
		pieces = [];
		status.textContent = '';
		draw();
		return;
	}
	timer = setTimeout(async () => {
		request = new AbortController();
		try {
			const body = { text, seed: Math.floor(Math.random() * 2 ** 32), seen, ...style() };
			const told = await (await post('/api/funny', body, request.signal)).json();
			pieces = told.pieces;
			status.textContent = pieces.some((p) => p.options.length) ? '' : 'Tästä ei keksitty mitään.';
			remember(told.told ?? []);
			draw();
		} catch (error) {
			if (error.name === 'AbortError') return;
			status.textContent = 'Muunnos ei onnistunut.';
			console.error('Could not rewrite the text.', error);
		}
	}, wait);
}

area.oninput = () => {
	keep();
	change(300);
};
el('style').oninput = () => {
	try {
		localStorage.setItem(STYLE, JSON.stringify(style()));
	} catch {}
	change(150);
};
el('again').onclick = () => change(0);
el('copy').onclick = () => copy(compose(pieces).join(''));
change(0);
