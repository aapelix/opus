/** Effects over the page, on one canvas that is drawn only while there is something to draw. */

import { pick } from "../src/ideas.ts";

export const INK = "#1f102a";
export const COLOURS = ["#ffd93b", "#ea6262", "#abdd64", "#5ba6f0", "#bf7adf", "#ffae84", "#ffffff"];
export const STICKERS = ["HAH!", "OHO!", "", "HYVÄ!", "HYI!", "?!"];
const STICKER_COLOURS = ["#ffd93b", "#5ba6f0", "#ea6262", "#abdd64", "#bf7adf", "#ffae84"];

const HEART = new Path2D("M0 9C-14 0-12-11-5-11-2-11 0-9 0-6 0-9 2-11 5-11 12-11 14 0 0 9Z");
const FISH = new Path2D("M-12 0C-7-8 4-8 8-1L14-6 14 7 8 2C4 8-7 8-12 0Z");
const STAR = new Path2D("M0-11 3-3.5 11-3 5 2.5 7 10.5 0 6-7 10.5-5 2.5-11-3-3-3.5Z");
const SQUARE = new Path2D("M-7-7H7V7H-7Z");
const BALL = new Path2D("M7 0A7 7 0 1 1-7 0 7 7 0 1 1 7 0Z");
const SHAPES = [FISH, STAR, SQUARE, BALL, FISH];

const isCalm = matchMedia("(prefers-reduced-motion: reduce)");
const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d")!;
canvas.className = "fx";
canvas.setAttribute("aria-hidden", "true");

/** Effect draws itself and tells if it goes on. */
type Effect = (seconds: number) => boolean;
const effects = new Set<Effect>();
let last = 0;
let scale = 1;

function frame(now: number): void {
	const seconds = Math.min(0.05, (now - last) / 1000);
	last = now;
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	for (const effect of effects) if (!effect(seconds)) effects.delete(effect);
	if (effects.size) requestAnimationFrame(frame);
	else canvas.remove();
}

function add(effect: Effect): void {
	if (!effects.size) {
		scale = Math.min(2, devicePixelRatio);
		canvas.width = innerWidth * scale;
		canvas.height = innerHeight * scale;
		ctx.lineJoin = "round";
		document.body.append(canvas);
		last = performance.now();
		requestAnimationFrame(frame);
	}
	effects.add(effect);
}

/** place sets where to draw, by the pixels of the page. */
function place(x: number, y: number, size: number, turn = 0): void {
	const [c, s] = [Math.cos(turn) * size * scale, Math.sin(turn) * size * scale];
	ctx.setTransform(c, s, -s, c, x * scale, y * scale);
}

function inked(shape: Path2D, colour: string, width = 3): void {
	ctx.lineWidth = width;
	ctx.strokeStyle = INK;
	ctx.stroke(shape);
	ctx.fillStyle = colour;
	ctx.fill(shape);
}

interface Bit {
	x: number;
	y: number;
	vx: number;
	vy: number;
	turn: number;
	spin: number;
	size: number;
	shape: Path2D;
	colour: string;
	left: number;
}

function fly(bits: Bit[], weight = 1300, drag = 1.6): void {
	add((s) => {
		let isAny = false;
		const slow = Math.exp(-drag * s);
		for (const b of bits) {
			b.left -= s;
			if (b.left <= 0 || b.y > innerHeight + 30) continue;
			isAny = true;
			b.vy += weight * s;
			b.vx *= slow;
			b.vy *= slow;
			b.x += b.vx * s;
			b.y += b.vy * s;
			b.turn += b.spin * s;
			place(b.x, b.y, b.size * Math.min(1, b.left * 4), b.turn);
			inked(b.shape, b.colour);
		}
		return isAny;
	});
}

const some = (least: number, most: number) => least + Math.random() * (most - least);

const bit = (x: number, y: number, vx: number, vy: number, left: number): Bit => ({
	x, y, vx, vy, left, turn: some(0, 6), spin: some(-9, 9), size: some(0.7, 1.3), shape: pick(SHAPES, Math.random), colour: pick(COLOURS, Math.random),
});

/** burst throws bits up from a place. */
export function burst(x: number, y: number, n = 26, force = 620): void {
	if (isCalm.matches || document.hidden) return;
	fly(
		Array.from({ length: n }, () => {
			const angle = some(-Math.PI, 0);
			const speed = some(0.4, 1) * force;
			return bit(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed - force * 0.3, some(0.7, 1.4));
		}),
	);
}

/** rain drops bits over the whole page. */
export function rain(n = Math.min(130, innerWidth / 7)): void {
	if (isCalm.matches || document.hidden) return;
	fly(Array.from({ length: n }, () => bit(some(0, innerWidth), some(-innerHeight, -20), some(-60, 60), some(100, 300), 6)), 420, 1.1);
}

/** dust puffs from the feet of an otter that lands. */
export function dust(x: number, y: number): void {
	if (isCalm.matches || document.hidden) return;
	fly(Array.from({ length: 5 }, (_, i) => ({ ...bit(x, y, (i - 2) * some(40, 80), some(-90, -20), some(0.2, 0.4)), shape: BALL, colour: "#ffffff", size: some(0.3, 0.7) })), 200, 3);
}

/** stick lets a word or a heart float up from a place. */
export function stick(n: number, x: number, y: number): void {
	if (document.hidden) return;
	const [text, colour] = [STICKERS[n], STICKER_COLOURS[n]];
	const [tilt, side, size] = [some(-0.25, 0.25), some(-50, 50), some(0.9, 1.25)];
	let at = 0;
	add((s) => {
		at += s / 1.5;
		if (at >= 1) return false;
		const grown = at < 0.12 ? 1.4 * (at / 0.12) : 1 + 0.4 * Math.max(0, 1 - (at - 0.12) * 12);
		place(x + side * at + Math.sin(at * 9) * 8, y - 190 * (1 - (1 - at) ** 2), grown * size * Math.min(1, (1 - at) * 5), tilt + Math.sin(at * 9) * 0.1);
		if (!text) {
			ctx.scale(2, 2);
			inked(HEART, colour, 4);
			return true;
		}
		ctx.font = "700 30px Katagami, sans-serif";
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.lineWidth = 9;
		ctx.strokeStyle = INK;
		ctx.strokeText(text, 0, 0);
		ctx.fillStyle = colour;
		ctx.fillText(text, 0, 0);
		return true;
	});
}

const CLOSE = 0.26;
const OPEN = 0.42;
let covered: (() => void) | undefined;

/** iris closes a hole over the page, calls f when nothing shows, and opens it again. */
export function iris(f: () => void): void {
	// Another change while it closes comes in place of the first.
	if (covered) return void (covered = f);
	if (isCalm.matches || document.hidden) return f();
	covered = f;
	let at = 0;
	const most = Math.hypot(innerWidth, innerHeight) / 2 + 20;
	const run = () => {
		const f = covered;
		covered = undefined;
		f?.();
	};
	// The page may be hidden before it closes, and then nothing is drawn.
	const late = setTimeout(run, 600);
	add((s) => {
		at += s;
		const isClosing = at < CLOSE;
		if (!isClosing && covered) {
			clearTimeout(late);
			run();
			at = CLOSE;
		}
		const t = isClosing ? 1 - at / CLOSE : (at - CLOSE - 0.05) / OPEN;
		if (!isClosing && t >= 1) return false;
		const r = most * Math.max(0, t) ** 2;
		place(innerWidth / 2, innerHeight / 2, 1);
		ctx.beginPath();
		ctx.rect(-innerWidth, -innerHeight, 2 * innerWidth, 2 * innerHeight);
		ctx.arc(0, 0, r, 0, 7, true);
		ctx.fillStyle = INK;
		ctx.fill();
		if (r > 1) {
			ctx.beginPath();
			ctx.arc(0, 0, r, 0, 7);
			ctx.lineWidth = 14;
			ctx.strokeStyle = COLOURS[0];
			ctx.stroke();
		}
		return true;
	});
}

/** middle gives the middle of the first element that fits, or of the page. */
export function middle(selector: string): [number, number] {
	const box = document.querySelector(selector)?.getBoundingClientRect();
	return box ? [box.x + box.width / 2, box.y + box.height / 2] : [innerWidth / 2, innerHeight / 2];
}

export const atPlayer = (id: number) => middle(`[data-player="${id}"]`);
