/** Draws the strokes of a drawing on a canvas, all at once or as they come. */

import { apply, HEIGHT, INKS, SIZES, WIDTH, type Op, type Stroke } from "../src/sheet.ts";

/** SHARP is how many pixels the canvas has for each unit of the paper. */
const SHARP = 1.5;
const [W, H] = [WIDTH * SHARP, HEIGHT * SHARP];
/** ALIKE is how much the colours of two pixels may differ for a fill to go on. */
const ALIKE = 96;

const KEPT = 5;

const LONGEST = 3500;
const SHORTEST = 700;

function bytesOf(hex: string): number {
	const n = parseInt(hex.slice(1), 16);
	return ((255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
}

const differs = (a: number, b: number) =>
	Math.abs((a & 255) - (b & 255)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)) > ALIKE;

type Line = Extract<Stroke, { ink: number }>;

export class Painter {
	strokes: Stroke[] = [];
	private ctx: CanvasRenderingContext2D;
	/** queue has what others drew and is not on the canvas yet. */
	private queue: Op[] = [];
	private timer = 0;
	/** kept has the drawing after each of the last fills, as fills are slow to do again. */
	private kept: { n: number; image: ImageData }[] = [];
	/** onPen tells where the pen of another is, or that it is up. */
	onPen?: (at?: [number, number]) => void;

	constructor(canvas: HTMLCanvasElement) {
		canvas.width = W;
		canvas.height = H;
		this.ctx = canvas.getContext("2d", { willReadFrequently: true })!;
		this.ctx.lineCap = this.ctx.lineJoin = "round";
		this.ctx.setTransform(SHARP, 0, 0, SHARP, 0, 0);
		this.clear();
	}

	private clear(): void {
		this.ctx.fillStyle = INKS[0];
		this.ctx.fillRect(0, 0, WIDTH, HEIGHT);
	}

	/** show draws the whole drawing. */
	show(strokes: Stroke[]): void {
		this.stop();
		this.strokes = strokes;
		this.redraw();
	}

	stop(): void {
		cancelAnimationFrame(this.timer);
		this.timer = 0;
		this.queue = [];
		this.kept = [];
	}

	private redraw(): void {
		// What is under the last emptying does not show.
		const from = this.strokes.findLastIndex((s) => "clear" in s) + 1;
		this.kept = this.kept.filter(({ n }) => n <= this.strokes.length);
		const last = this.kept.at(-1);
		if (last && last.n >= from) this.ctx.putImageData(last.image, 0, 0);
		else this.clear();
		for (let n = Math.max(from, last?.n ?? 0); n < this.strokes.length; n++) this.whole(this.strokes[n], n + 1);
	}

	/** whole draws the stroke that makes the drawing n strokes long. */
	private whole(s: Stroke, n: number): void {
		if ("clear" in s) this.clear();
		else if ("fill" in s) this.kept = [...this.kept.slice(1 - KEPT), { n, image: this.fill(s.at[0], s.at[1], INKS[s.fill]) }];
		else this.line(s, 0, true);
	}

	/**
	 * line draws a line from one of its points on, as curves between the middles
	 * of its points. Its last half waits for the next point or the end, so that
	 * the line is the same however its points came.
	 */
	private line({ ink, size, at }: Line, from: number, isWhole: boolean): void {
		const { ctx } = this;
		const n = at.length / 2;
		const x = (i: number) => at[2 * Math.max(0, i)];
		const y = (i: number) => at[2 * Math.max(0, i) + 1];
		ctx.strokeStyle = ctx.fillStyle = INKS[ink];
		ctx.lineWidth = SIZES[size];
		ctx.beginPath();
		if (n === 1) {
			// A line that goes nowhere does not show, so a click makes a dot.
			ctx.arc(x(0), y(0), SIZES[size] / 2, 0, 2 * Math.PI);
			return ctx.fill();
		}
		const first = Math.max(0, from);
		ctx.moveTo((x(first - 2) + x(first - 1)) / 2, (y(first - 2) + y(first - 1)) / 2);
		for (let i = first; i < n; i++) ctx.quadraticCurveTo(x(i - 1), y(i - 1), (x(i - 1) + x(i)) / 2, (y(i - 1) + y(i)) / 2);
		if (isWhole) ctx.lineTo(x(n - 1), y(n - 1));
		ctx.stroke();
	}

	/** fill pours a colour on a place, and a pixel over the edge, where the line is soft. */
	private fill(x: number, y: number, hex: string): ImageData {
		const { ctx } = this;
		const image = ctx.getImageData(0, 0, W, H);
		const px = new Uint32Array(image.data.buffer);
		const ink = bytesOf(hex);
		const start = Math.floor(y * SHARP) * W + Math.floor(x * SHARP);
		const under = px[start];
		const isIn = new Uint8Array(W * H);
		const fits = (i: number) => !isIn[i] && (px[i] === under || !differs(px[i], under));
		const stack = [start];
		const spans: [number, number][] = [];
		while (stack.length) {
			const at = stack.pop()!;
			if (!fits(at)) continue;
			const row = at - (at % W);
			let [left, right] = [at, at];
			while (left > row && fits(left - 1)) left--;
			while (right < row + W - 1 && fits(right + 1)) right++;
			isIn.fill(1, left, right + 1);
			spans.push([left, right]);
			for (const next of [-W, W]) {
				if (left + next < 0 || left + next >= W * H) continue;
				let isOpen = false;
				for (let i = left + next; i <= right + next; i++) {
					const is = fits(i);
					if (is && !isOpen) stack.push(i);
					isOpen = is;
				}
			}
		}
		for (const [from, to] of spans) {
			px.fill(ink, from % W ? from - 1 : from, (to + 1) % W ? to + 2 : to + 1);
			if (from >= W) px.fill(ink, from - W, to - W + 1);
			if (to < W * H - W) px.fill(ink, from + W, to + W + 1);
		}
		ctx.putImageData(image, 0, 0);
		return image;
	}

	/** apply makes a change and draws it at once. */
	apply(op: Op): void {
		const last = this.strokes.at(-1);
		const before = last && "ink" in last ? last.at.length / 2 : 0;
		if (!apply(this.strokes, op)) return;
		if (op[0] === "undo") this.redraw();
		else if (op[0] === "to") this.line(last as Line, before, false);
		else if (op[0] === "end") last && "ink" in last && this.line(last, before, true);
		else this.whole(this.strokes.at(-1)!, this.strokes.length);
	}

	/** follow draws a change that came from another, a few points in each frame so that the line grows evenly. */
	follow(op: Op): void {
		if (op[0] === "to") {
			const at = op.slice(1) as number[];
			for (let i = 0; i < at.length; i += 2) this.queue.push(["to", at[i], at[i + 1]]);
		} else this.queue.push(op);
		// Frames do not come to a page that is not shown.
		if (document.hidden) this.drain(this.queue.length);
		else this.timer ||= requestAnimationFrame(this.step);
	}

	private step = (): void => {
		this.drain(Math.ceil(this.queue.length / 5));
		this.timer = this.queue.length ? requestAnimationFrame(this.step) : 0;
	};

	private drain(n: number): void {
		for (const op of this.queue.splice(0, n)) {
			this.apply(op);
			if (op[0] === "to" || op[0] === "line") this.onPen?.(op.slice(-2) as [number, number]);
			else this.onPen?.();
		}
	}

	/** catchUp draws at once what is still to be drawn of the others. */
	catchUp(): void {
		this.drain(this.queue.length);
	}

	/** play draws a drawing again as it was drawn, but faster. */
	play(strokes: Stroke[]): void {
		this.stop();
		this.clear();
		this.strokes = [];
		const ops = strokes.flatMap((s): Op[] => {
			if ("clear" in s) return [["clear"]];
			if ("fill" in s) return [["fill", s.fill, s.at[0], s.at[1]]];
			const rest = Array.from({ length: s.at.length / 2 - 1 }, (_, i): Op => ["to", s.at[2 * i + 2], s.at[2 * i + 3]]);
			return [["line", s.ink, s.size, s.at[0], s.at[1]], ...rest, ["end"]];
		});
		const long = Math.min(LONGEST, Math.max(SHORTEST, ops.length * 6));
		const start = performance.now();
		let done = 0;
		const step = () => {
			const most = Math.ceil(ops.length * Math.min(1, (performance.now() - start) / long));
			while (done < most) this.apply(ops[done++]);
			this.timer = done < ops.length ? requestAnimationFrame(step) : 0;
		};
		step();
	}
}
