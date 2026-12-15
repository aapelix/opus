const WORD = /\p{Alphabetic}(?:[\p{Alphabetic}-]*\p{Alphabetic})?/gu;
const mirror = el('mirror');
const found = el('found');
let marks = [];
let current;
let markTimer;
let pickTimer;
let markRequest;
let wordRequest;

function draw() {
	const text = area.value;
	const all = marks.map((m) => ({
		start: m.start,
		end: m.end,
		kind: m.synonyms ? 'synonyms' : m.idioms ? 'idiom' : 'none',
		current: current?.start === m.start
	}));
	if (current && !marks.some((m) => m.start === current.start)) {
		all.push({ start: current.start, end: current.end, kind: 'none', current: true });
	}
	all.sort((a, b) => a.start - b.start);
	const out = [];
	let upTo = 0;
	for (const m of all) {
		if (m.start < upTo) continue;
		const mark = document.createElement('mark');
		mark.dataset.kind = m.kind;
		mark.toggleAttribute('data-current', m.current);
		mark.textContent = text.slice(m.start, m.end);
		out.push(text.slice(upTo, m.start), mark);
		upTo = m.end;
	}
	mirror.replaceChildren(...out, `${text.slice(upTo)}\n`);
}

function say(message) {
	found.dataset.empty = message;
	found.replaceChildren();
}

function check() {
	clearTimeout(markTimer);
	markRequest?.abort();
	const text = area.value;
	if (!text.trim()) {
		status.textContent = '';
		return;
	}
	markTimer = setTimeout(async () => {
		markRequest = new AbortController();
		try {
			marks = await (await post('/api/marks', { text, seed: 0 }, markRequest.signal)).json();
			status.textContent = marks.length ? '' : 'Ei ehdotuksia.';
			draw();
		} catch (error) {
			if (error.name === 'AbortError') return;
			status.textContent = 'Ehdotuksia ei saatu.';
			console.error('Could not check the text.', error);
		}
	}, 400);
}

async function pick() {
	const pos = area.selectionStart;
	if (document.activeElement !== area || pos !== area.selectionEnd) return;
	const text = area.value;
	let hit;
	for (const m of text.matchAll(WORD)) {
		if (m.index <= pos && pos <= m.index + m[0].length) hit = { start: m.index, end: m.index + m[0].length, word: m[0] };
	}
	if (hit && current && hit.start === current.start && hit.word === current.word) return;
	wordRequest?.abort();
	if (!hit) return;
	current = hit;
	draw();
	const from = Math.max(...['.', '!', '?', '\n'].map((c) => (hit.start ? text.lastIndexOf(c, hit.start - 1) : -1))) + 1;
	const rest = text.slice(hit.end).search(/[.!?\n]/);
	const sentence = text.slice(from, rest < 0 ? undefined : hit.end + rest);
	wordRequest = new AbortController();
	try {
		const body = await (await post('/api/alternatives', { sentence, word: hit.word }, wordRequest.signal)).text();
		if (current === hit) found.innerHTML = body;
	} catch (error) {
		if (error.name === 'AbortError') return;
		if (current === hit) {
			current = undefined;
			draw();
			say('Ehdotuksia ei saatu.');
		}
		console.error('Could not load suggestions.', error);
	}
}

function later(event) {
	clearTimeout(pickTimer);
	pickTimer = setTimeout(pick, event.type === 'click' ? 0 : 300);
}

area.oninput = (event) => {
	keep();
	marks = [];
	current = undefined;
	wordRequest?.abort();
	if (!area.value.trim()) say('Valitse sana tekstistä.');
	draw();
	check();
	later(event);
};
area.onclick = later;
area.onkeyup = later;
found.onclick = (event) => {
	const form = event.target.closest('[data-form]')?.dataset.form;
	if (!form || !current) return;
	const { start, end } = current;
	area.focus();
	area.setSelectionRange(start, end);
	if (!document.execCommand('insertText', false, form)) {
		area.setRangeText(form, start, end, 'end');
		area.dispatchEvent(new Event('input'));
	}
};
el('copy').onclick = () => copy(area.value);
draw();
check();
