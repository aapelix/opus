// Checks spelling in a worker of the proofreader's page, with the engine and
// the dictionary in the browser. The text isn't sent anywhere.
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let engine;

async function get(path) {
	const res = await fetch(path);
	if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
	return res;
}

// counted tells the page how much of a file of size bytes has come, in percent.
// It counts in tens, as screen readers read each out.
function counted(size) {
	let got = 0;
	let told = 0;
	return new TransformStream({
		transform(part, to) {
			got += part.length;
			const now = 10 * Math.floor((10 * got) / size);
			if (now > told) postMessage({ loaded: (told = now) });
			to.enqueue(part);
		}
	});
}

function put(at, bytes) {
	new Uint8Array(engine.memory.buffer, at >>> 0, bytes.length).set(bytes);
}

async function start({ wasm, words, size }) {
	const [code, files] = await Promise.all([
		get(wasm).then((res) => res.arrayBuffer()),
		get(words).then((res) => new Response(res.body.pipeThrough(counted(size)).pipeThrough(new DecompressionStream("gzip"))).arrayBuffer())
	]);
	engine = (await WebAssembly.instantiate(code, { host: { read: () => 0 } })).instance.exports;
	put(engine.file(0, files.byteLength), new Uint8Array(files));
	engine.learn();
}

function spell(text) {
	const bytes = encoder.encode(text);
	put(engine.input(bytes.length), bytes);
	const at = engine.spell() >>> 0;
	const size = new DataView(engine.memory.buffer).getUint32(at, true);
	return JSON.parse(decoder.decode(new Uint8Array(engine.memory.buffer, at + 4, size)));
}

// The first message has the addresses of the files, and the rest are texts.
let ready;
onmessage = async ({ data }) => {
	try {
		if (!ready) return await (ready = start(data));
		await ready;
		postMessage({ issues: spell(data) });
	} catch (error) {
		console.error("Could not check the spelling.", error);
		postMessage({ failed: true });
	}
};
