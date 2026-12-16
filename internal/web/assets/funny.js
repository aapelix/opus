const out = el('out');
const FEW = 3;
let pieces = [];
let nodes = [];
let last = new Map();
let told = new Set();
let timer;
let request;

const shown = (p) => p.options[p.at]?.text ?? p.text;

function keepChance(p, near) {
	const top = Math.max(...p.options.map((o) => o.weight));
	return (top >= 10 ? 0.4 : top >= 5 ? 0.5 : 0.75) + (near ? 0.25 : 0);
}

function compose(ps) {
	const words = ps.map((p) => (p.options.length ? shown(p) : p.text));
	const at = (i) => words[i] ?? '';
	const following = (i) => {
		let j = i + 1;
		while (j < words.length && !at(j)) j++;
		return j;
	};
	let trail = '';
	let before = -1;
	ps.forEach((p, i) => {
		if (at(i) || !p.options.length) {
			if (at(i)) {
				trail = (trail + at(i)).slice(-40);
				before = i;
			}
			return;
		}
		let next = following(i);
		if (next >= words.length) return;
		const prev = at(before);
		if ((before < 0 || /\s$/.test(prev)) && at(next).startsWith(' ')) {
			words[next] = at(next).slice(1);
			next = following(next - 1);
		} else if (prev.endsWith(' ') && /^[.,!?;:)]/.test(at(next))) {
			words[before] = prev.slice(0, -1);
		}
		if (next < words.length && (!trail.trim() || /[.!?]["”)]?\s*$/.test(trail))) {
			words[next] = at(next).charAt(0).toUpperCase() + at(next).slice(1);
		}
	});
	return words;
}

function roll(p, near) {
	const key = p.text && p.text.toLowerCase().replace(/p[aä]$/, '');
	const before = key ? last.get(key) : undefined;
	if (p.text && before !== p.options.length && Math.random() < keepChance(p, near)) {
		p.at = p.options.length;
		return key ? [key, p.at] : undefined;
	}
	const ways = p.options.map((o, i) => ({ at: i, weight: o.weight }));
	if (key && before !== undefined && ways.length < FEW) ways.push({ at: ways.length, weight: 1 });
	const others = ways.filter((w) => w.at !== before && !(p.text === '' && told.has(p.options[w.at]?.text ?? '')));
	let left = Math.random() * others.reduce((sum, w) => sum + w.weight, 0);
	p.at = (others.find((w) => (left -= w.weight) < 0) ?? others[0] ?? ways[0])?.at ?? 0;
	return key ? [key, p.at] : undefined;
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
		s.title = p.text ? `Alun perin: ${p.text}` : 'Lisätty';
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
			const res = await post('/api/funny', { text, seed: Math.floor(Math.random() * 2 ** 32) }, request.signal);
			const got = (await res.json()).map((p) => ({ ...p, at: 0 }));
			status.textContent = got.some((p) => p.options.length) ? '' : 'Tästä ei keksitty mitään.';
			const now = [];
			let near = false;
			for (const p of got) {
				if (!p.options.length) {
					if (/\S/.test(p.text)) near = false;
					continue;
				}
				const r = roll(p, near && !!p.text);
				if (r) now.push(r);
				if (p.text) near = p.at < p.options.length;
			}
			last = new Map(now);
			const added = got.filter((p) => p.options.length && !p.text).map(shown);
			told = new Set([...added, ...[...told].slice(0, 20)]);
			pieces = got;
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
el('again').onclick = () => change(0);
el('copy').onclick = () => copy(compose(pieces).join(''));
change(0);
