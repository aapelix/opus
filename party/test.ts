import assert from "node:assert/strict";
import { test } from "node:test";
import { idea } from "./src/ideas.ts";
import { pagesOf, TEXT_MAX, type Asked, type DrawView, type Mode, type PhoneView, type FakeView, type Told, type View } from "./src/protocol.ts";
import { isMode, Room, tidy, type Kept } from "./src/room.ts";
import { hit, isStill, move, newBall } from "./web/ball.ts";
import { crossed } from "./web/cross.ts";
import { DRUMS, VOICES } from "./web/instruments.ts";
import { MODES, STYLES } from "./web/styles.ts";
import { formOf } from "./web/form.ts";
import { compose, type Note } from "./web/tune.ts";
import { apply, isOp, LINE_MAX, type Stroke } from "./src/sheet.ts";
import { DRAWN, isNear, TOPICS } from "./src/words.ts";

const LOOK = { fur: 1, hat: 2, face: 3, thing: 4 };

/** Table is a room with players whose clock the test sets. */
class Table {
	now = 1_000_000;
	seed = 1;
	keys = 0;
	told = new Map<number, Told[]>();
	dropped: [number, string][] = [];
	room: Room;

	constructor(mode: Mode, n: number, options = { rounds: 0, pace: 1 }) {
		this.room = new Room(this.wires);
		for (let i = 0; i < n; i++) this.join(`Pelaaja ${i}`);
		this.ask(this.ids[0], { t: "set", mode, options });
		this.ask(this.ids[0], { t: "start" });
	}

	wires = {
		now: () => this.now,
		random: () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647,
		key: () => `key${++this.keys}`,
		send: (id: number, told: Told) => void this.told.set(id, [...(this.told.get(id) ?? []), told]),
		drop: (id: number, why: string) => void this.dropped.push([id, why]),
	};

	get ids(): number[] {
		return this.room.kept.members.map((m) => m.id);
	}

	join(name: string, key?: string, isSure?: boolean): number {
		const m = this.room.join({ t: "hello", name, look: LOOK, key, isSure })!;
		this.settle();
		return m.id;
	}

	settle(): void {
		this.room.settle();
	}

	ask(id: number, asked: Asked): void {
		this.room.hear(id, asked);
		this.settle();
	}

	/** pass lets time go by, and wakes the room when it asked to be. */
	pass(ms: number): void {
		const end = this.now + ms;
		for (let at = this.room.next(); at !== undefined && at <= end; at = this.room.next()) {
			this.now = Math.max(this.now, at);
			this.room.tick();
			this.settle();
		}
		this.now = end;
	}

	view(id: number): View {
		const view = this.told.get(id)!.findLast((x) => x.t === "view")!;
		return view.view;
	}

	game<G>(id: number): G {
		return this.view(id).game as G;
	}

	/** revive makes the room anew from what is saved, as when it wakes from sleep. */
	revive(): void {
		const [kept, sheets]: [Kept, Map<string, Stroke[]>] = structuredClone([this.room.kept, this.room.sheets]);
		this.room = new Room(this.wires, kept, sheets);
	}
}

test("the word lists are whole", () => {
	assert.ok(DRAWN.every((all) => all.length > 800));
	const all = DRAWN.flat();
	assert.deepEqual(all.filter((w, i) => all.indexOf(w) < i), []);
	for (const w of all) assert.match(w, /^[A-Za-zÅÄÖåäö' -]{2,32}$/);
	assert.ok(TOPICS.length > 100);
	for (const [topic, words] of TOPICS) assert.ok(words.length > 12 && new Set(words).size === words.length, topic);
});

test("an idea fits, and is seldom the same", () => {
	const ideas = Array.from({ length: 3000 }, (_, i) => idea(seeded(i + 1)));
	assert.ok(ideas.every((s) => s.length <= TEXT_MAX && /^\p{Lu}/u.test(s)));
	assert.ok(new Set(ideas).size > 2990);
});

test("a guess may be near", () => {
	assert.ok(isNear("hämähäki", "hämähäkki") && isNear("Kirahvit", "kirahvi") && !isNear("kissa", "koira") && !isNear("a", "talo"));
});

test("only sound drawing is taken", () => {
	assert.ok(isOp(["line", 1, 0, 10, 10]) && isOp(["to", 1, 2, 3, 4]) && isOp(["undo"]));
	for (const op of [null, [], ["line", 99, 0, 1, 1], ["to", 1], ["to", 1.5, 2], ["to", 1, 1e9], ["fill", 1, 800, 0], ["undo", 1], ["x"]]) assert.ok(!isOp(op), JSON.stringify(op));
	const strokes: Stroke[] = [];
	assert.ok(!apply(strokes, ["to", 1, 1]) && !apply(strokes, ["undo"]) && !apply(strokes, ["clear"]));
	for (const op of [["line", 1, 0, 1, 1], ["to", 2, 2], ["clear"], ["undo"]]) assert.ok(isOp(op) && apply(strokes, op));
	assert.deepEqual(strokes, [{ ink: 1, size: 0, at: [1, 1, 2, 2] }]);
});

test("texts are cleaned", () => {
	assert.equal(tidy("  a\u0000\n b\u202e  ", 10), "a b");
	assert.equal(tidy("äääää", 3), "äää");
	assert.equal(tidy({}, 3), "");
});

test("a drawing is guessed", () => {
	const t = new Table("draw", 3);
	const { artist } = t.game<DrawView>(t.ids[0]);
	const [a, b] = t.ids.filter((id) => id !== artist);
	assert.equal(t.game<DrawView>(a).words, undefined);
	const [[word]] = t.game<DrawView>(artist).words!;
	t.ask(a, { t: "choose", n: 0 });
	t.ask(artist, { t: "choose", n: "length" as never });
	assert.equal(t.game<DrawView>(a).step, "choose");
	t.ask(artist, { t: "choose", n: 0 });
	const g = t.game<DrawView>(a);
	assert.match(g.word, /^[_ -]+$/);
	assert.equal(t.game<DrawView>(artist).word, word);

	t.ask(artist, { t: "op", id: g.sheet, op: ["line", 1, 1, 5, 5] });
	t.ask(a, { t: "op", id: g.sheet, op: ["clear"] });
	assert.equal(t.room.sheets.get(g.sheet)!.length, 1);
	assert.equal(t.told.get(a)!.at(-1)!.t, "op");
	t.revive();
	t.ask(b, { t: "sheet", id: g.sheet });
	assert.deepEqual(t.told.get(b)!.at(-1), { t: "sheet", id: g.sheet, strokes: [{ ink: 1, size: 1, at: [5, 5] }] });

	t.ask(a, { t: "say", text: ` ${word.toUpperCase()}!` });
	assert.ok(t.game<DrawView>(a).knows && !t.game<DrawView>(b).knows);
	assert.ok(!JSON.stringify(t.told.get(b)).includes(`"${word}`));
	t.ask(a, { t: "say", text: `se oli ${word}` });
	assert.ok(!JSON.stringify(t.told.get(b)).includes(`se oli`));
	t.pass(40_000);
	t.ask(b, { t: "say", text: word });
	const { step, gains } = t.game<DrawView>(b);
	assert.equal(step, "show");
	assert.ok(gains[a] > gains[b] && gains[b] > 0 && gains[artist] > 0);
});

test("letters are given, and the game ends by itself", () => {
	const t = new Table("draw", 2);
	const { artist } = t.game<DrawView>(t.ids[0]);
	const other = t.ids.find((id) => id !== artist)!;
	t.pass(12_000);
	const { word } = t.game<DrawView>(artist);
	t.pass(74_000);
	const given = [...t.game<DrawView>(other).word].filter((c) => /\p{L}/u.test(c)).length;
	assert.equal(given, Math.min(3, Math.floor(word.replace(/\P{L}/gu, "").length / 3)));
	t.pass(300_000);
	assert.equal(t.view(other).stage, "end");
});

test("the turn of an artist who left goes to the next", () => {
	const t = new Table("draw", 3);
	const { artist } = t.game<DrawView>(t.ids[0]);
	const [a] = t.ids.filter((id) => id !== artist);
	t.room.leave(artist);
	t.settle();
	t.pass(9_000);
	assert.notEqual(t.game<DrawView>(a).artist, artist);
});

test("the books go around so that no one gets the same twice", () => {
	for (const n of [3, 4, 7, 11]) {
		const t = new Table("phone", n);
		const steps = Math.min(n, 8);
		for (let step = 0; step < steps; step++) {
			for (const id of t.ids) {
				const g = t.game<PhoneView>(id);
				assert.equal(g.task, step === 0 ? "write" : step % 2 ? "draw" : "tell");
				if (step) assert.notEqual(g.from!.by, id);
				if (g.sheet) t.ask(id, { t: "op", id: g.sheet, op: ["line", 1, 1, step, id] });
				else t.ask(id, { t: "text", text: `teksti ${step} ${id}` });
			}
			t.revive();
			for (const id of t.ids) t.ask(id, { t: "done", isDone: true });
		}
		const [host] = t.ids;
		const seen: number[][] = [];
		while (t.view(host).stage === "game") {
			const g = t.game<PhoneView>(host);
			assert.equal(g.task, "album");
			if (g.pages.length === steps) seen.push(g.pages.map((p) => p.by));
			t.ask(t.ids[1], { t: "next" });
			t.ask(host, { t: "next" });
		}
		assert.equal(seen.length, n);
		for (const by of seen) assert.equal(new Set(by).size, steps);
	}
});

test("a long story goes around many times, and no one gets it back too soon", () => {
	for (const n of [3, 4, 5, 8, 12]) {
		for (const rounds of [1, 2]) {
			const t = new Table("phone", n, { rounds, pace: 2 });
			const [host] = t.ids;
			while (t.game<PhoneView>(host).task !== "album") t.pass(50_000);
			const seen = new Set<number>();
			while (t.view(host).stage === "game") {
				const { pages, book, steps } = t.game<PhoneView>(host);
				assert.equal(steps, pagesOf(n)[rounds]);
				if (pages.length === steps) {
					const by = pages.map((p) => p.by);
					by.forEach((id, i) => assert.ok(!by.slice(Math.max(0, i - 2), i).includes(id)));
					for (let i = 0; i + n <= steps; i += n) assert.equal(new Set(by.slice(i, i + n)).size, n);
					assert.ok(pages.at(-1)!.text);
					seen.add(book);
				}
				t.ask(host, { t: "next" });
			}
			assert.equal(seen.size, n);
		}
	}
});

test("the host may make this page the last one", () => {
	const t = new Table("phone", 4, { rounds: 2, pace: 1 });
	const [host, other] = t.ids;
	t.pass(40_000);
	t.ask(other, { t: "next" });
	assert.equal(t.game<PhoneView>(other).steps, 21);
	t.ask(host, { t: "next" });
	assert.deepEqual([t.game<PhoneView>(other).task, t.game<PhoneView>(other).steps], ["draw", 2]);
	for (const id of t.ids) t.ask(id, { t: "done", isDone: true });
	assert.equal(t.game<PhoneView>(other).task, "album");
});

test("a laugh counts once, and an empty text gets an idea", () => {
	const t = new Table("phone", 3);
	t.pass(40_000);
	const g = t.game<PhoneView>(t.ids[0]);
	assert.equal(g.task, "draw");
	assert.ok(g.from!.text!.length > 10);
	t.pass(200_000);
	const { pages: [page] } = t.game<PhoneView>(t.ids[0]);
	for (const id of t.ids) for (let i = 0; i < 3; i++) t.ask(id, { t: "laugh" });
	assert.equal(t.view(t.ids[0]).players.find((p) => p.id === page.by)!.score, 2);
});

/** drawAll makes each draw their lines in turn, until the vote. */
function drawAll(t: Table): void {
	for (let g = t.game<FakeView>(t.ids[0]); g.step === "draw"; g = t.game<FakeView>(t.ids[0])) {
		const [id, ink] = [g.artist!, g.inks[g.artist!]];
		const other = t.ids.find((x) => x !== id)!;
		const n = t.room.sheets.get(g.sheet)!.length;
		t.ask(other, { t: "op", id: g.sheet, op: ["line", g.inks[other], 1, 0, 0] });
		t.ask(id, { t: "op", id: g.sheet, op: ["line", g.inks[other], 1, 0, 0] });
		t.ask(id, { t: "op", id: g.sheet, op: ["fill", ink, 0, 0] });
		assert.equal(t.room.sheets.get(g.sheet)!.length, n);
		t.ask(id, { t: "op", id: g.sheet, op: ["line", ink, 1, 0, 0] });
		t.ask(id, { t: "op", id: g.sheet, op: ["line", ink, 1, 9, 9] });
		t.ask(id, { t: "op", id: g.sheet, op: ["to", 800, 0] });
		t.revive();
		t.ask(id, { t: "op", id: g.sheet, op: ["to", 800 - LINE_MAX / 2, 0, 800, 0] });
		assert.deepEqual(t.room.sheets.get(g.sheet)!.at(-1), { ink, size: 1, at: [0, 0, 800, 0] });
		t.ask(id, { t: "op", id: g.sheet, op: ["end"] });
	}
}

/** fakeTable is at the vote, and tells who is fake and what the word is. */
function fakeTable(n: number) {
	const t = new Table("fake", n);
	const fake = t.ids.find((id) => t.game<FakeView>(id).role === "fake")!;
	const others = t.ids.filter((id) => id !== fake);
	const word = t.game<FakeView>(others[0]).word!;
	t.pass(7_000);
	return { t, fake, others, word };
}

const points = (t: Table, id: number) => t.view(t.ids[0]).players.find((p) => p.id === id)!.score;

test("the fake one does not get to know the word, and may steal the win", () => {
	const { t, fake, others, word } = fakeTable(4);
	drawAll(t);
	const g = t.game<FakeView>(fake);
	assert.deepEqual([g.step, g.word, t.room.sheets.get(g.sheet)!.length], ["vote", undefined, 12]);
	t.ask(fake, { t: "vote", id: fake });
	assert.deepEqual(t.game<FakeView>(fake).voted, []);
	for (const id of others) t.ask(id, { t: "vote", id: fake });
	assert.equal(t.game<FakeView>(fake).votes, undefined);
	assert.ok(!JSON.stringify(t.told.get(fake)).includes(`"${word}"`));
	t.ask(fake, { t: "vote", id: others[0] });
	assert.deepEqual([t.game<FakeView>(others[0]).step, t.game<FakeView>(others[0]).fake], ["reveal", fake]);
	t.pass(7_000);
	const { step, options } = t.game<FakeView>(fake);
	assert.deepEqual([step, options.length, new Set(options).size], ["guess", 8, 8]);
	t.ask(others[0], { t: "choose", n: options.indexOf(word) });
	t.ask(fake, { t: "choose", n: "length" as never });
	assert.equal(t.game<FakeView>(fake).step, "guess");
	t.ask(fake, { t: "choose", n: options.indexOf(word) });
	assert.equal(t.game<FakeView>(fake).word, word);
	assert.deepEqual([points(t, fake), points(t, others[0])], [200, 100]);
});

test("a fake one who is caught and does not know the word gets nothing", () => {
	const { t, fake, others } = fakeTable(3);
	drawAll(t);
	for (const id of others) t.ask(id, { t: "vote", id: fake });
	t.pass(35_000 + 7_000 + 20_000);
	assert.deepEqual([points(t, fake), points(t, others[0])], [0, 200]);
});

test("a tied vote lets the fake one go, and the game goes on by itself", () => {
	const { t, fake, others: [a, b] } = fakeTable(3);
	t.pass(9 * 13_000);
	t.ask(a, { t: "vote", id: fake });
	t.ask(b, { t: "vote", id: a });
	t.pass(35_000 + 7_000);
	assert.deepEqual([points(t, fake), points(t, a), points(t, b)], [300, 100, 0]);
	const late = t.join("Myöhäinen");
	assert.equal(t.game<FakeView>(late).role, "watch");
	t.pass(9_000);
	assert.notEqual(t.game<FakeView>(late).role, "watch");
	t.pass(1_000_000);
	assert.equal(t.view(a).stage, "end");
});

test("the turn of one who left is passed", () => {
	const { t } = fakeTable(4);
	const { order, artist } = t.game<FakeView>(t.ids[0]);
	assert.equal(artist, order[0]);
	const [first, gone, third] = order;
	t.room.leave(gone);
	t.settle();
	const { sheet, inks } = t.game<FakeView>(first);
	t.ask(first, { t: "op", id: sheet, op: ["line", inks[first], 1, 1, 1] });
	t.ask(first, { t: "op", id: sheet, op: ["end"] });
	assert.equal(t.game<FakeView>(first).artist, third);
});

test("a player comes back by key, and the host changes when away for long", () => {
	const t = new Table("fake", 3);
	const [a, b] = t.ids;
	const { key } = t.room.member(a)!;
	assert.notEqual(t.join("Toinen", key), a);
	assert.equal(t.join("Sama", key, true), a);
	assert.deepEqual(t.dropped, [[a, "moved"]]);
	t.room.leave(a);
	t.settle();
	assert.equal(t.view(b).host, a);
	t.pass(31_000);
	assert.equal(t.view(b).host, b);
	assert.equal(t.join("Sama", key), a);
	for (const id of t.ids) t.room.leave(id);
	assert.ok(!t.room.isOver);
	t.now += 600_000;
	assert.ok(t.room.isOver);
});

test("names differ, and only the host rules", () => {
	const t = new Table("draw", 1);
	const b = t.join("pelaaja 0");
	assert.equal(t.view(b).players[1].name, "pelaaja 0 2");
	t.ask(b, { t: "start" });
	t.ask(b, { t: "kick", id: t.ids[0] });
	assert.equal(t.view(b).stage, "lobby");
	t.ask(t.ids[0], { t: "kick", id: b });
	assert.deepEqual(t.dropped, [[b, "kicked"]]);
	assert.equal(t.ids.length, 1);
	assert.ok(t.room.isBarred("key2"));
	assert.ok(!t.room.isBarred("key1") && !t.room.isBarred(undefined));
});

test("a game goes on when anyone is kicked in the middle", () => {
	for (const mode of ["draw", "phone", "fake"] as const) {
		for (const who of [1, 2, 3]) {
			for (const after of [0, 9_000, 40_000, 95_000]) {
				const t = new Table(mode, 4);
				const [host, id] = [t.ids[0], t.ids[who]];
				t.pass(after);
				t.ask(host, { t: "kick", id });
				assert.ok(!t.ids.includes(id));
				for (let i = 0; i < 40 && t.view(host).stage === "game"; i++) {
					t.pass(60_000);
					t.ask(host, { t: "next" });
				}
				assert.equal(t.view(host).stage, "end", `${mode} ${who} ${after}`);
			}
		}
	}
});

test("a game that is no more is not one", () => {
	assert.ok(isMode("draw") && !isMode("race") && !isMode("toString"));
});

test("a look is one there is", () => {
	const t = new Table("draw", 1);
	const [a] = t.ids;
	t.ask(a, { t: "stop" });
	t.ask(a, { t: "me", name: "A", look: { fur: 11, hat: 12, face: -1, thing: 0.5 } });
	assert.deepEqual(t.view(a).players[0].look, { fur: 11, hat: 0, face: 0, thing: 0 });
});

test("the ball is told to the others in the lobby", () => {
	const t = new Table("draw", 1);
	const [a, b] = [t.ids[0], t.join("B")];
	const balls = (id: number) => t.told.get(id)!.filter((x) => x.t === "ball").length;
	const ball = { ...newBall(), n: 3 };
	t.ask(a, { t: "ball", ball });
	t.ask(a, { t: "ball", ball: { ...ball, vy: NaN } });
	t.ask(a, { t: "ball", ball: undefined as never });
	assert.deepEqual([balls(a), balls(b)], [0, 1]);
	t.ask(a, { t: "start" });
	t.ask(a, { t: "ball", ball });
	assert.equal(balls(b), 1);
});

test("the ball stays in the lobby, and comes to rest", () => {
	const ball = { ...newBall(), vx: 1.2, vy: 900, n: 4 };
	for (let i = 0; i < 3000; i++) {
		move(ball, 1 / 60, 350, 200);
		assert.ok(ball.x > 0 && ball.x < 1 && ball.y >= 0 && ball.y <= 200);
	}
	assert.ok(isStill(ball));
	assert.equal(ball.n, 0);
	const still = { x: ball.x, y: 0, vy: 0, way: 0 };
	assert.equal(hit(ball, still, 350), false);
	assert.ok(hit(ball, { ...still, vy: 400 }, 350));
	assert.equal(ball.n, 1);
});

/** seeded gives the same numbers each time. */
const seeded = (seed: number) => {
	let n = seed * 7919;
	return () => (n = (n * 16807) % 2147483647) / 2147483647;
};

test("a tune is in a scale, and its melody comes back", () => {
	const SCALES = Object.values(MODES).flatMap(({ steps, roots }) => roots.map((root) => steps.map((step) => (root + step) % 12)));
	for (const style of STYLES) {
		for (let seed = 1; seed < 40; seed++) {
			const { steps, tempo } = compose(style, seeded(seed));
			const name = `${style.name} ${seed}`;
			assert.ok(tempo >= style.tempo[0] && tempo <= style.tempo[1]);
			assert.equal(steps.length % style.bar, 0);
			const minutes = steps.length / style.beat / tempo;
			assert.ok(minutes > 0.6 && minutes < 4, `${name} ${minutes}`);
			for (const { part, sound, keys, long } of steps.flat()) {
				assert.ok(long > 0 && (sound === "wind" || sound in DRUMS || sound in VOICES));
				for (const key of keys) assert.ok(key >= 28 && key <= 100, `${name} ${part} ${key}`);
			}
			const bars = Array.from({ length: steps.length / style.bar }, (_, i) => steps.slice(i * style.bar, (i + 1) * style.bar).map((at) => at.filter((n) => n.part === "lead").flatMap((n) => n.keys)));
			assert.ok(bars.every((bar) => SCALES.some((scale) => bar.flat().every((key) => scale.includes(key % 12)))), name);
			const pairs = bars.slice(1).map((bar, i) => JSON.stringify([bars[i], bar]));
			assert.ok(pairs.some((pair, i) => /\d/.test(pair) && pairs.indexOf(pair) < i), name);
		}
	}
});

test("a band strays a little from the beat, and a machine does not", () => {
	for (const style of STYLES) {
		const notes = compose(style, seeded(5)).steps.flat().filter(({ part }) => part !== "rise");
		const late = notes.map((note) => note.late ?? 0);
		if (style.hand === 0) assert.ok(late.every((time) => !time), style.name);
		else assert.ok(new Set(late).size > notes.length / 2 && Math.max(...late) < 0.06, style.name);
	}
});

test("a rock band plays with every other band now and then", () => {
	for (const style of STYLES) {
		const mixed = Array.from({ length: 60 }, (_, i) => crossed(style, seeded(i * 97 + 1))).filter((other) => other !== style);
		// No other quiet style is in the time of the ballad, and an orchestra has no guests.
		if (style.name === "ballad" || style.isFilm) assert.equal(mixed.length, 0);
		else assert.ok(mixed.length > 10 && mixed.length < 40, `${style.name} ${mixed.length}`);
		for (const { name, bar, beat, grooves } of mixed) {
			const [own, guest] = name.split(" + ").map((name) => STYLES.find((other) => other.name === name)!);
			assert.ok(!guest.isFilm && !own.isRock === !!guest.isRock && !own.isQuiet === !guest.isQuiet, name);
			assert.deepEqual([bar, beat], [own.bar, own.beat]);
			for (const row of grooves.flatMap((groove) => Object.values(groove))) assert.equal(row.length % bar, 0, name);
		}
	}
});

test("a guitar holds a chord low, damps some, and bends a string to a note", () => {
	const style = STYLES.find(({ name }) => name === "arena")!;
	const notes = Array.from({ length: 20 }, (_, i) => compose(style, seeded(i + 1))).flatMap(({ steps }) => steps.flat());
	const chords = notes.filter(({ part, sound }) => part === "stab" && sound === "crunch");
	assert.ok(chords.some(({ long }) => long < 1) && chords.some(({ long }) => long > 2));
	for (const { keys: [root, fifth] } of chords) assert.ok(root < 60 && [6, 7].includes(fifth - root));
	assert.ok(notes.some(({ sound, grace }) => sound === "howl" && grace));
});

test("no two tunes of a style have the same order", () => {
	for (const style of [{ isQuiet: false }, { isQuiet: true }, { isFilm: true }]) {
		const forms = Array.from({ length: 50 }, (_, i) => formOf(style, 34, seeded(i + 1)).map(({ bars, parts }) => bars + parts.join()).join(" "));
		assert.equal(new Set(forms).size, forms.length);
	}
});

test("a film tune ends higher than it starts, over a drone", () => {
	for (const style of STYLES.filter(({ isFilm }) => isFilm)) {
		for (let seed = 1; seed < 20; seed++) {
			const { steps } = compose(style, seeded(seed));
			const force = (from: Note[][]) => from.flat().reduce((sum, { loud }) => sum + loud, 0) / from.length;
			const part = 2 * style.bar;
			assert.ok(steps[0].some(({ part }) => part === "drone"), style.name);
			assert.ok(force(steps.slice(0, part)) < force(steps.slice(-part - style.bar, -style.bar)), `${style.name} ${seed}`);
		}
	}
});

test("the rows of a style are whole bars, and each mood has many styles", () => {
	for (const { name, bar, grooves, extras, bass, stab } of STYLES) {
		for (const row of [...grooves.flatMap((groove) => Object.values(groove)), ...extras.map(([, row]) => row)]) {
			assert.match(row, /^[xohl.]+$/, name);
			assert.ok(row.length === bar || row.length === 2 * bar, `${name} ${row}`);
		}
		for (const row of [...bass, ...stab]) assert.ok(/^[xo.a13578]+$/.test(row) && row.length === bar, `${name} ${row}`);
	}
	for (const mood of ["lobby", "draw", "phone", "fake", "end"] as const) assert.ok(STYLES.filter(({ moods }) => moods.includes(mood)).length >= 8, mood);
});
