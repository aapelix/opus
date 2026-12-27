/** Drawings, as the strokes they are made of. */

export const WIDTH = 800;
export const HEIGHT = 600;
/** INKS are the colours to draw with. The first is that of the paper. */
export const INKS = [
	"#ffffff", "#1f102a", "#7b6c80", "#c4bbb3",
	"#cc3048", "#ea6262", "#ffb879", "#a35b3a",
	"#ffd93b", "#abdd64", "#2f9e58", "#5ba6f0",
	"#3b4fc4", "#8f5bd1", "#f27fc0", "#ffd9c7",
];
export const SIZES = [4, 10, 22, 48];

/** LINE_SIZE is the size of the lines in Valesaukko, and LINE_MAX how long one may be. */
export const LINE_SIZE = 1;
export const LINE_MAX = 1500;

const STROKES_MAX = 3000;
const NUMBERS_MAX = 60_000;
/** AWAY is how far outside the paper a line may go. */
const AWAY = 400;

/** Stroke is a line, a fill or an emptying of the paper. A line has its points as x and y by turns. */
export type Stroke = { ink: number; size: number; at: number[] } | { fill: number; at: number[] } | { clear: true };

/** Op is a change to a drawing. */
export type Op =
	| ["line", ink: number, size: number, x: number, y: number]
	| ["to", ...at: number[]]
	| ["fill", ink: number, x: number, y: number]
	/** end tells that the pen is up. */
	| ["end"]
	| ["clear"]
	| ["undo"];

const isIn = (n: unknown, least: number, most: number): n is number => Number.isInteger(n) && (n as number) >= least && (n as number) <= most;
const isX = (n: unknown) => isIn(n, -AWAY, WIDTH + AWAY);
const isY = (n: unknown) => isIn(n, -AWAY, HEIGHT + AWAY);

/** isOp checks what a browser sent. */
export function isOp(op: unknown): op is Op {
	if (!Array.isArray(op)) return false;
	const [kind, ...n] = op;
	if (kind === "line") return n.length === 4 && isIn(n[0], 0, INKS.length - 1) && isIn(n[1], 0, SIZES.length - 1) && isX(n[2]) && isY(n[3]);
	if (kind === "to") return n.length > 1 && n.length % 2 === 0 && n.every((v, i) => (i % 2 ? isY(v) : isX(v)));
	if (kind === "fill") return n.length === 3 && isIn(n[0], 0, INKS.length - 1) && isIn(n[1], 0, WIDTH - 1) && isIn(n[2], 0, HEIGHT - 1);
	return (kind === "end" || kind === "clear" || kind === "undo") && !n.length;
}

/** apply makes a change to a drawing, or gives false if it can't. */
export function apply(strokes: Stroke[], op: Op): boolean {
	const last = strokes.at(-1);
	if (op[0] === "end") return !!last;
	if (op[0] === "undo") return !!strokes.pop();
	if (op[0] === "to") {
		if (!last || !("ink" in last)) return false;
		last.at.push(...(op.slice(1) as number[]));
		return true;
	}
	if (op[0] === "clear") {
		if (!last || "clear" in last) return false;
		strokes.push({ clear: true });
	} else if (op[0] === "fill") {
		strokes.push({ fill: op[1], at: [op[2], op[3]] });
	} else {
		strokes.push({ ink: op[1], size: op[2], at: [op[3], op[4]] });
	}
	return true;
}

/** hasRoom is true if a drawing may still grow. */
export function hasRoom(strokes: Stroke[]): boolean {
	return strokes.length < STROKES_MAX && strokes.reduce((n, s) => n + ("at" in s ? s.at.length : 0), 0) < NUMBERS_MAX;
}

/** lengthOf gives the length of a line through points. */
export function lengthOf(at: number[]): number {
	let n = 0;
	for (let i = 2; i < at.length; i += 2) n += Math.hypot(at[i] - at[i - 2], at[i + 1] - at[i - 1]);
	return n;
}
