const el = (id) => document.getElementById(id);
const area = el('text');
const status = el('status');
const KEY = area.dataset.keep ?? 'sana-text';

try {
	area.value = sessionStorage.getItem(KEY) ?? '';
} catch {}

function keep() {
	try {
		sessionStorage.setItem(KEY, area.value);
	} catch {}
}

async function post(path, body, signal) {
	const res = await fetch(path, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
		signal
	});
	if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { res });
	return res;
}

async function copy(text) {
	try {
		await navigator.clipboard.writeText(text);
		status.textContent = 'Kopioitu.';
	} catch {
		status.textContent = 'Kopiointi ei onnistunut.';
	}
}
