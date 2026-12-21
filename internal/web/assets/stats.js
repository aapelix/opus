// Omat luvut: the numbers of the user's own text and own words, next to the
// numbers of Finnish that the page was built with.
const own = document.querySelector('.own-stats');
const VOWELS = 'aeiouyäöå';
const LETTERS = 'abcdefghijklmnopqrstuvwxyzåäö';
const [wordLen, sentenceLen, vowelShare, lemmaLen, topLetter, topWord, topStart] = own.dataset.finnish.split(' ');
const fi = (n, digits = 1) => n.toLocaleString('fi-FI', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const share = (n) => `${fi(100 * n)} %`;

function words(text) {
	return text
		.toLowerCase()
		.split(/[^\p{L}\p{M}-]+/u)
		.map((w) => w.replace(/^-+|-+$/g, ''))
		.filter(Boolean);
}

// top gives the most common of list, or a dash when nothing comes twice.
function top(list) {
	const n = new Map();
	for (const x of list) n.set(x, (n.get(x) ?? 0) + 1);
	let best = '';
	for (const [k, v] of n) if (v > (n.get(best) ?? 1)) best = k;
	return best || '–';
}

const longest = (ws) => ws.reduce((a, w) => (w.length > a.length ? w : a), '');
const average = (ws) => ws.reduce((n, w) => n + [...w].length, 0) / ws.length;

function fill(table, rows) {
	const body = table.querySelector('tbody');
	body.replaceChildren(
		...rows.map(([label, mine, theirs]) => {
			const tr = document.createElement('tr');
			const th = document.createElement('th');
			th.scope = 'row';
			th.textContent = label;
			const a = document.createElement('td');
			a.textContent = mine;
			const b = document.createElement('td');
			b.textContent = theirs;
			tr.append(th, a, b);
			return tr;
		})
	);
}

function text() {
	const value = area.value;
	const ws = words(value);
	const table = el('text-stats');
	table.hidden = !ws.length;
	if (!ws.length) return;
	const sentences = value.split(/[.!?]+(?=\s|$)/).filter((s) => words(s).length).length || 1;
	const letters = [...ws.join('')].filter((c) => LETTERS.includes(c));
	const vowels = letters.filter((c) => VOWELS.includes(c)).length;
	fill(table, [
		['Sanoja', ws.length, '–'],
		['Lauseita', sentences, '–'],
		['Sanan pituus', fi(average(ws)), fi(+wordLen)],
		['Lauseen pituus', fi(ws.length / sentences), fi(+sentenceLen)],
		['Vokaaleja', share(vowels / (letters.length || 1)), share(+vowelShare)],
		['Yleisin kirjain', top(letters), topLetter],
		['Yleisin sana', top(ws), topWord],
		['Pisin sana', longest(ws), '–']
	]);
}

function mineWords() {
	const box = el('word-stats');
	const looked = mine.words('history').map((x) => x.word.toLowerCase());
	const kept = mine.words('saved').map((x) => x.word.toLowerCase());
	const ws = [...new Set([...looked, ...kept])];
	box.hidden = !ws.length;
	if (!ws.length) return;
	fill(box.querySelector('table'), [
		['Katsottuja', looked.length, '–'],
		['Tallennettuja', kept.length, '–'],
		['Sanan pituus', fi(average(ws)), fi(+lemmaLen)],
		['Yleisin alkukirjain', top(ws.map((w) => [...w][0])), topStart],
		['Pisin sana', longest(ws), '–']
	]);
}

area.addEventListener('input', () => {
	keep();
	text();
});
addEventListener('mine', mineWords);
text();
mineWords();
