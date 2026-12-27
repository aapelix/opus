/** The paper, and the tools to draw on it. */

import { useEffect, useRef, useState } from "preact/hooks";
import { HEIGHT, INKS, LINE_MAX, LINE_SIZE, SIZES, WIDTH, type Op } from "../src/sheet.ts";
import { ask, on } from "./net.ts";
import { Painter } from "./paint.ts";
import { Button, Icon } from "./parts.tsx";
import { sound } from "./sound.ts";

/** OFTEN is how many milliseconds of a line are sent at a time. */
const OFTEN = 33;
const NEAR = 2;

const NAMES = [
	"valkoinen", "musta", "harmaa", "vaaleanharmaa", "punainen", "vaaleanpunainen", "persikka", "ruskea",
	"keltainen", "vaaleanvihreä", "vihreä", "vaaleansininen", "sininen", "violetti", "pinkki", "iho",
];

type Tool = "pen" | "rubber" | "fill";

interface Needs {
	sheet: string;
	canDraw?: boolean;
	/** isPlayed draws it again stroke by stroke. */
	isPlayed?: boolean;
	/** line leaves no tools but a pen of one ink, which draws one line in each turn. */
	line?: { ink: number; turn: number };
	children?: preact.ComponentChildren;
}

export function Pad({ sheet, canDraw, isPlayed, line, children }: Needs) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const pen = useRef<HTMLDivElement>(null);
	const painter = useRef<Painter>(undefined);
	const well = useRef<HTMLElement>(null);
	const isReady = useRef(false);
	/** spent is the last turn whose line is drawn. */
	const spent = useRef(-1);
	const [tool, use] = useState<Tool>("pen");
	const [ink, dip] = useState(1);
	const [size, widen] = useState(1);
	const held = useRef({ tool, ink, size, canDraw, line });
	held.current = line ? { tool: "pen", ink: line.ink, size: LINE_SIZE, canDraw, line } : { tool, ink, size, canDraw, line };

	const put = (op: Op) => {
		painter.current!.apply(op);
		ask({ t: "op", id: sheet, op });
	};

	const point = (at?: [number, number]) => {
		const { style } = pen.current!;
		style.opacity = at ? "1" : "0";
		if (!at) return;
		const last = painter.current!.strokes.at(-1);
		if (last && "ink" in last) style.setProperty("--nib", INKS[last.ink]);
		style.transform = `translate(${(at[0] / WIDTH) * canvas.current!.clientWidth}px, ${(at[1] / HEIGHT) * canvas.current!.clientHeight}px)`;
	};

	useEffect(() => {
		const paint = (painter.current ??= new Painter(canvas.current!));
		isReady.current = false;
		spent.current = -1;
		paint.show([]);
		paint.onPen = point;
		if (!sheet) return;
		const offs = [
			on("sheet", ({ id, strokes }) => {
				if (id !== sheet) return;
				isReady.current = true;
				if (isPlayed) paint.play(strokes);
				else paint.show(strokes);
			}),
			on("op", ({ id, op }) => id === sheet && isReady.current && paint.follow(op)),
			// After a break in the connection, it is asked for again.
			on("welcome", () => ask({ t: "sheet", id: sheet })),
		];
		ask({ t: "sheet", id: sheet });
		return () => {
			for (const off of offs) off();
			paint.stop();
		};
	}, [sheet]);

	useEffect(() => {
		const el = canvas.current!;
		let box = el.getBoundingClientRect();
		let isDown = false;
		let last: [number, number] = [0, 0];
		let points: number[] = [];
		let drawn = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;

		const place = (e: PointerEvent): [number, number] => {
			const at = (n: number, from: number, long: number, most: number) => Math.round(Math.max(-60, Math.min(most + 60, ((n - from) / long) * most)));
			return [at(e.clientX, box.x, box.width, WIDTH), at(e.clientY, box.y, box.height, HEIGHT)];
		};
		const flush = () => {
			clearTimeout(timer);
			timer = undefined;
			if (points.length) ask({ t: "op", id: sheet, op: ["to", ...points] });
			points = [];
		};
		const down = (e: PointerEvent) => {
			const { tool, ink, size, canDraw, line } = held.current;
			if (!canDraw || !isReady.current || isDown || e.button || line?.turn === spent.current) return;
			e.preventDefault();
			(document.activeElement as HTMLElement | null)?.blur();
			box = el.getBoundingClientRect();
			last = place(e);
			if (tool === "fill") {
				const [x, y] = last;
				if (x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT) put(["fill", ink, x, y]), sound.pop(-6);
				return;
			}
			if (line) spent.current = line.turn;
			painter.current!.catchUp();
			point();
			drawn = 0;
			isDown = true;
			el.setPointerCapture(e.pointerId);
			put(["line", tool === "rubber" ? 0 : ink, tool === "rubber" ? Math.max(2, size) : size, ...last]);
		};
		const move = (e: PointerEvent) => {
			if (!isDown) return;
			if (!held.current.canDraw) return lose();
			const most = held.current.line ? LINE_MAX : Infinity;
			const fresh: number[] = [];
			for (const one of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
				let at = place(one);
				const long = Math.hypot(at[0] - last[0], at[1] - last[1]);
				if (long < NEAR || drawn >= most) continue;
				const part = Math.min(1, (most - drawn) / long);
				if (part < 1) at = [Math.round(last[0] + (at[0] - last[0]) * part), Math.round(last[1] + (at[1] - last[1]) * part)];
				drawn += long;
				last = at;
				fresh.push(...at);
			}
			if (!fresh.length) return;
			painter.current!.apply(["to", ...fresh]);
			points.push(...fresh);
			timer ??= setTimeout(flush, OFTEN);
			if (well.current) well.current.style.scale = `${Math.max(0, 1 - drawn / LINE_MAX)} 1`;
			if (drawn >= most) up();
		};
		/** lose drops a line the time ran out on. The room has what there was of it by then. */
		const lose = () => {
			isDown = false;
			clearTimeout(timer);
			timer = undefined;
			points = [];
			ask({ t: "sheet", id: sheet });
		};
		const up = () => {
			if (!isDown) return;
			if (!held.current.canDraw) return lose();
			isDown = false;
			flush();
			put(["end"]);
		};
		const key = (e: KeyboardEvent) => {
			if (!held.current.canDraw || held.current.line || isDown || e.target instanceof HTMLInputElement) return;
			if (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey)) return e.preventDefault(), put(["undo"]);
			if (e.ctrlKey || e.metaKey) return;
			const tools: Record<string, Tool> = { b: "pen", e: "rubber", f: "fill" };
			if (tools[e.key]) use(tools[e.key]);
			if (/^[1-4]$/.test(e.key)) widen(Number(e.key) - 1);
		};
		el.addEventListener("pointerdown", down);
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerup", up);
		el.addEventListener("pointercancel", up);
		addEventListener("keydown", key);
		return () => {
			up();
			clearTimeout(timer);
			el.removeEventListener("pointerdown", down);
			el.removeEventListener("pointermove", move);
			el.removeEventListener("pointerup", up);
			el.removeEventListener("pointercancel", up);
			removeEventListener("keydown", key);
		};
	}, [sheet]);

	const pickInk = (n: number) => {
		dip(n);
		if (tool === "rubber") use("pen");
	};
	return (
		<>
			<div class="easel">
				<div class={`paper ${canDraw ? "open" : ""}`}>
					<canvas ref={canvas} aria-label="Piirros" role="img" />
					<div class="pen" ref={pen}><Icon name="pen" /></div>
					{children}
				</div>
			</div>
			{canDraw && line && (
				<div class="tools strip">
					<p class="says">Sinun vuorosi! Piirrä yksi viiva.</p>
					<div class="meter"><i ref={well} style={{ background: INKS[line.ink] }} /></div>
				</div>
			)}
			{canDraw && !line && (
				<div class="tools" role="toolbar" aria-label="Piirtovälineet">
					<div class="inks">
						{INKS.map((hex, n) => <button type="button" style={{ background: hex }} aria-label={NAMES[n]} aria-pressed={n === ink && tool !== "rubber"} onClick={() => pickInk(n)} />)}
					</div>
					<div class="sizes">
						{SIZES.map((_, n) => <button type="button" aria-label={`Koko ${n + 1}`} aria-pressed={n === size} onClick={() => widen(n)}><i style={{ "--n": n }} /></button>)}
					</div>
					<div class="kinds">
						<Button class="tool" label="Kynä (B)" isOn={tool === "pen"} onClick={() => use("pen")}><Icon name="pen" /></Button>
						<Button class="tool" label="Täyttö (F)" isOn={tool === "fill"} onClick={() => use("fill")}><Icon name="fill" /></Button>
						<Button class="tool" label="Kumi (E)" isOn={tool === "rubber"} onClick={() => use("rubber")}><Icon name="rubber" /></Button>
						<Button class="tool" label="Kumoa" onClick={() => put(["undo"])}><Icon name="undo" /></Button>
						<Button class="tool" label="Tyhjennä" onClick={() => put(["clear"])}><Icon name="bin" /></Button>
					</div>
				</div>
			)}
		</>
	);
}
