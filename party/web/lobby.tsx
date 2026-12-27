/** The lobby: the otters wait and hop around while the host picks a game. */

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { LEAST, pagesOf, type Mode, type Options, type Player } from "../src/protocol.ts";
import { hit, isStill, move as roll, newBall, RADIUS } from "./ball.ts";
import { Dresser } from "./dress.tsx";
import { burst, dust, INK, middle } from "./fx.ts";
import { Aim } from "./kick.tsx";
import { ask, isHost, on, rename, state, type Own } from "./net.ts";
import { Otter } from "./otter.tsx";
import { Button, Choices, Icon, Rule, Stickers, Word } from "./parts.tsx";
import { sound } from "./sound.ts";

interface About {
	name: string;
	text: string;
	/** rounds names the lengths of a game for so many players. */
	rounds: (players: number) => string[];
	art: preact.VNode;
}

export const MODES: Record<Mode, About> = {
	draw: {
		name: "Piirrä ja arvaa",
		text: "Yksi piirtää, muut arvaavat. Nopein saa eniten.",
		rounds: () => ["1 kierros", "2 kierrosta", "3 kierrosta"],
		art: <path pathLength={1} d="M16 58Q28 30 42 46T72 34M58 12 80 26 62 54 50 58 48 45Z" />,
	},
	phone: {
		name: "Rikkinäinen puhelin",
		text: "Kirjoita, piirrä, kerro mitä näet. Lopussa katsotaan, mitä jäi jäljelle.",
		rounds: (players) => pagesOf(players).map((n) => `${n} sivua`),
		art: <path pathLength={1} d="M12 14H56V40H34L22 52V40H12ZM66 28H84V54H78V64L68 54H44V48" />,
	},
	fake: {
		name: "Valesaukko",
		text: "Sama kuva, viiva kerrallaan. Yksi ei tiedä, mitä piirretään. Kuka?",
		rounds: () => ["2 kuvaa", "3 kuvaa", "5 kuvaa"],
		art: <path pathLength={1} d="M10 26Q32 12 49 26 66 12 88 26 90 58 68 56 55 54 49 42 43 54 30 56 8 58 10 26ZM25 37Q31 32 37 38M61 38Q67 32 73 37" />,
	},
};
const PACES = ["Rauhassa", "Reippaasti", "Vauhdilla"];

const RUN = 300;
const HOP = 430;
const LEAP = 780;
const WEIGHT = 2000;
const STEP = 0.12;
/** PAUSE is the least time in seconds between two hits of the ball. */
const PAUSE = 0.22;
/** CHEER is how many hits of the ball in a row are worth a cheer, and again as many. */
const CHEER = 5;

/** Body is an otter that moves by itself to where it is told. */
interface Body {
	x: number;
	to: number;
	y: number;
	vy: number;
	/** squash is how flat it is after landing. */
	squash: number;
	way: number;
}

/** Stage is the floor where the otters hop. It moves them itself, past Preact, as they move in every frame. */
function Stage({ players }: { players: Player[] }) {
	const floor = useRef<HTMLDivElement>(null);
	const bodies = useRef(new Map<number, Body>()).current;
	const looks = useRef(new Map<number, string>()).current;
	const run = useRef(() => {});
	const hop = (id: number) => {
		const b = bodies.get(id);
		if (b && !b.y && !b.vy) b.vy = HOP;
		run.current();
	};

	const send = (id: number, x: number) => {
		const b = bodies.get(id);
		if (!b) return;
		const isNear = Math.abs(x - b.x) < 0.04;
		b.to = isNear ? b.x : x;
		if (isNear && !b.y) b.vy = LEAP;
		if (isNear) sound.hop();
		run.current();
	};

	useLayoutEffect(() => {
		for (const id of bodies.keys()) if (!players.some((p) => p.id === id)) bodies.delete(id);
		// The new ones drop from above.
		for (const { id, x } of players) if (!bodies.has(id)) bodies.set(id, { x, to: x, y: 320, vy: 0, squash: 0, way: 1 });
		run.current();
	}, [players.map((p) => p.id).join()]);

	// Those who change their clothes hop.
	useLayoutEffect(() => {
		for (const { id, look } of players) {
			const now = JSON.stringify(look);
			if (looks.has(id) && looks.get(id) !== now) hop(id);
			looks.set(id, now);
		}
	}, [players]);

	useEffect(() => {
		let timer = 0;
		let last = 0;
		const el = floor.current!;
		let [width, height] = [el.clientWidth, el.clientHeight];
		const sizes = new ResizeObserver(() => (([width, height] = [el.clientWidth, el.clientHeight]), run.current()));
		sizes.observe(el);

		const move = (b: Body, s: number): boolean => {
			const away = (b.to - b.x) * width;
			const isMoving = Math.abs(away) > 2;
			if (!b.y && !b.vy && isMoving) b.vy = HOP;
			if (b.y || b.vy) {
				b.vy -= WEIGHT * s;
				b.y += b.vy * s;
				if (isMoving) {
					b.way = Math.sign(away);
					b.x += (Math.sign(away) * Math.min(Math.abs(away), RUN * s)) / width;
				}
				if (b.y <= 0) {
					const force = -b.vy;
					b.y = b.vy = 0;
					b.squash = Math.min(0.35, force / 2400);
					if (force > 600) {
						const box = el.getBoundingClientRect();
						dust(box.x + b.x * width, box.bottom - 34);
						sound.land();
					}
				}
			}
			b.squash *= Math.exp(-9 * s);
			if (b.squash < 0.004) b.squash = 0;
			return isMoving || b.y > 0 || b.vy !== 0 || b.squash > 0;
		};

		let ball = newBall();
		let turn = 0;
		let rested = 0;
		const [toy, count] = [".ball", ".hits"].map((name) => el.querySelector<HTMLElement>(name)!);

		/** tell shows how many hits the ball has stayed up. */
		const tell = () => {
			const { n } = ball;
			count.textContent = n > 1 ? `${n}` : "";
			if (!n) return;
			sound.boing(Math.min(n, 14));
			if (n > 1) count.animate([{ scale: 1.7 }, { scale: 1 }], { duration: 260, easing: "cubic-bezier(0.34, 1.7, 0.5, 1)" });
			if (n % CHEER) return;
			sound.good();
			burst(...middle(".ball"), 14 + n);
		};
		const play = (s: number): boolean => {
			const { n } = ball;
			if (roll(ball, s, width, height) && n) tell();
			turn += (ball.vx * width * s) / RADIUS;
			rested += s;
			const me = bodies.get(state.me!);
			if (me && rested > PAUSE) {
				const away = (me.to - me.x) * width;
				if (hit(ball, { ...me, way: Math.abs(away) > 2 ? Math.sign(away) : 0 }, width)) {
					rested = 0;
					ask({ t: "ball", ball });
					if (ball.n > n) tell();
				}
			}
			toy.style.transform = `translate(${ball.x * width}px, ${-ball.y}px) rotate(${turn}rad)`;
			return !isStill(ball);
		};

		const frame = (now: number) => {
			const s = Math.min(0.033, (now - last) / 1000);
			last = now;
			let isMoving = false;
			for (const [id, b] of bodies) {
				if (move(b, s)) isMoving = true;
				const node = el.querySelector<HTMLElement>(`[data-player="${id}"]`);
				if (!node) continue;
				node.style.transform = `translate(${b.x * width}px, ${-b.y}px)`;
				const stretch = Math.max(-0.12, Math.min(0.16, Math.abs(b.vy) / 4200)) - b.squash;
				(node.firstElementChild as HTMLElement).style.transform = `scale(${b.way * (1 - stretch)}, ${1 + stretch})`;
			}
			if (play(s)) isMoving = true;
			timer = isMoving ? requestAnimationFrame(frame) : 0;
		};
		run.current = () => {
			if (timer) return;
			last = performance.now();
			timer = requestAnimationFrame(frame);
		};
		run.current();

		const offs = [
			on("walk", ({ id, x }) => id !== state.me && send(id, x)),
			on("stick", ({ id }) => hop(id)),
			on("ball", (told) => ((ball = told.ball), (rested = 0), tell(), run.current())),
			on("view", ({ view }) => {
				for (const p of view.players) if (p.id !== state.me && bodies.has(p.id) && !bodies.get(p.id)!.y) bodies.get(p.id)!.to = p.x;
				run.current();
			}),
		];
		const go = (x: number) => {
			const at = Math.min(0.96, Math.max(0.04, x));
			ask({ t: "walk", x: at });
			send(state.me!, at);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement || e.ctrlKey || e.metaKey) return;
			const me = bodies.get(state.me!);
			const by = { ArrowLeft: -STEP, ArrowRight: STEP, ArrowUp: 0, " ": 0 }[e.key];
			if (!me || by === undefined) return;
			e.preventDefault();
			go(by ? me.to + by : me.x);
		};
		const onDown = (e: PointerEvent) => go((e.clientX - el.getBoundingClientRect().x) / width);
		addEventListener("keydown", onKey);
		el.addEventListener("pointerdown", onDown);
		return () => {
			cancelAnimationFrame(timer);
			sizes.disconnect();
			removeEventListener("keydown", onKey);
			for (const off of offs) off();
		};
	}, []);

	return (
		<div class="stage" ref={floor}>
			{players.map((p) => (
				<div key={p.id} class={`actor ${p.isHere ? "" : "away"} ${p.id === state.me ? "me" : ""}`} data-player={p.id}>
					<div class="figure"><Otter look={p.look} /></div>
					<span class="tag">{p.id === state.view!.host && <Icon name="crown" />}{p.name}<Aim player={p} /></span>
				</div>
			))}
			<svg class="ball" viewBox="-20 -20 40 40" aria-hidden={true} stroke={INK} stroke-width="3" stroke-linejoin="round">
				<circle r="18" fill="#fffdf7" />
				<path d="M0 0-9-15.600A18 18 0 0 1 9-15.600ZM0 0 18 0A18 18 0 0 1 9 15.600ZM0 0-9 15.600A18 18 0 0 1-18 0Z" fill="#ea6262" />
				<circle r="4" fill="#ffd93b" />
			</svg>
			<p class="hint">Napauta, niin saukkosi loikkii. Pitäkää pallo ilmassa!</p>
			<b class="hits" aria-hidden={true} />
		</div>
	);
}

async function invite(code: string, onCopied: () => void): Promise<void> {
	const url = `${location.origin}/${code}`;
	try {
		if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ title: "aaropus kekkerit", url });
		await navigator.clipboard.writeText(url);
		onCopied();
	} catch {
		// They closed the share sheet, or the browser keeps the clipboard. The code is on the page.
	}
}

export function Lobby({ own, onOwn }: { own: Own; onOwn: (own: Own) => void }) {
	const { players, mode, options } = state.view!;
	const [isCopied, copied] = useState(false);
	const [isDressing, dress] = useState(false);
	const set = (mode: Mode, options: Options) => ask({ t: "set", mode, options });
	const here = players.filter((p) => p.isHere).length;
	const missing = LEAST[mode] - here;
	return (
		<main class="lobby">
			<div class="invite">
				<p>Huone</p>
				<Word text={state.code!} class="still" />
				<Button class="yes" onClick={() => invite(state.code!, () => (copied(true), burst(...middle(".invite .word"), 16), setTimeout(() => copied(false), 1800)))}><Icon name={isCopied ? "yes" : "link"} />{isCopied ? "Linkki kopioitu" : "Kutsu kaverit"}</Button>
				<Button isOn={isDressing} onClick={() => dress(!isDressing)}>Vaihda asua</Button>
			</div>
			{isDressing && (
				<div class="card pop dressing">
					<Dresser look={own.look} onChange={(look) => (onOwn({ ...own, look }), rename({ ...own, look }))} />
					<Button class="yes" onClick={() => dress(false)}>Valmis</Button>
				</div>
			)}
			<Stage players={players} />
			<Stickers />
			<section class="card picker" aria-label="Peli">
				<div class="modes">
					{Object.entries(MODES).map(([id, { name, text, art }]) => (
						<button type="button" class={`mode to-${id}`} aria-pressed={id === mode} disabled={!isHost()} onClick={() => (sound.pop(3), set(id as Mode, options))}>
							<svg viewBox="0 0 98 76" aria-hidden={true} fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">{art}</svg>
							<b>{name}</b>
							<span>{text}</span>
						</button>
					))}
				</div>
				<div class="settings">
					<Choices isOff={!isHost()} names={MODES[mode].rounds(Math.max(here, LEAST[mode]))} value={options.rounds} label="Pituus" onPick={(rounds) => set(mode, { ...options, rounds })} />
					<Choices isOff={!isHost()} names={PACES} value={options.pace} label="Vauhti" onPick={(pace) => set(mode, { ...options, pace })} />
				</div>
				<Rule wait={(host) => `${host} valitsee pelin ja aloittaa.`}>
					<Button class="big yes" isOff={missing > 0} onClick={() => ask({ t: "start" })}>
						{missing > 0 ? `Odotetaan vielä ${missing === 1 ? "yhtä" : "kahta"}` : "Aloita!"}
					</Button>
				</Rule>
			</section>
		</main>
	);
}
