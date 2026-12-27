/** The ball of the lobby. Each browser moves it on its own, and tells the others only when its own otter hits it. */

import type { Ball } from "../src/protocol.ts";

export const RADIUS = 18;
const WEIGHT = 1000;
const FLOOR = 0.7;
const CEILING = 0.5;
const SLOW = 90;
const FASTEST = 1.3;
/** An otter hits what is this near its middle, up to its head. */
const REACH = 46;
const HEAD = 100;
const KICK = 540;

/** Hitter is an otter, whose x is as that of the ball, and the rest in pixels. */
export interface Hitter {
	x: number;
	y: number;
	vy: number;
	/** way is where it goes: -1, 0 or 1. */
	way: number;
}

export const newBall = (): Ball => ({ x: 0.5, y: 190, vx: 0, vy: 0, n: 0 });

export const isStill = (b: Ball) => !b.y && !b.vy && Math.abs(b.vx) < 0.004;

/** move moves the ball by some seconds on a floor of a size, and tells if it fell on the floor. */
export function move(b: Ball, s: number, width: number, height: number): boolean {
	if (isStill(b)) return false;
	const side = RADIUS / width;
	const isRolling = !b.y && !b.vy;
	let isDown = false;
	if (isRolling) b.vx *= Math.exp(-1.3 * s);
	else {
		b.vy -= WEIGHT * s;
		b.y += b.vy * s;
	}
	b.x += b.vx * s;
	if (b.x < side || b.x > 1 - side) {
		b.x = b.x < side ? side : 1 - side;
		b.vx *= -0.8;
	}
	const top = height - 2 * RADIUS;
	if (b.y > top) {
		b.y = top;
		b.vy = -Math.abs(b.vy) * CEILING;
	}
	if (b.y < 0) {
		isDown = true;
		b.y = b.n = 0;
		b.vy = b.vy < -SLOW ? -b.vy * FLOOR : 0;
		b.vx *= 0.85;
	}
	return isDown;
}

/** hit lets an otter hit the ball, and tells if it did. One that stands still only heads what falls on it. */
export function hit(b: Ball, by: Hitter, width: number): boolean {
	const [dx, dy] = [(b.x - by.x) * width, b.y - by.y];
	if (Math.abs(dx) > REACH || dy > HEAD || dy < -RADIUS) return false;
	const isStanding = !by.y && !by.vy && !by.way;
	if (isStanding && (b.vy >= 0 || dy < HEAD / 2)) return false;
	const vx = isStanding ? b.vx * 0.6 + (dx * 3) / width : (dx * 4 + by.way * 130) / width;
	b.vx = Math.max(-FASTEST, Math.min(FASTEST, vx));
	b.vy = isStanding ? Math.max(170, -b.vy * 0.65) : KICK + 0.3 * Math.max(0, by.vy);
	if (!isStanding) b.n++;
	return true;
}
