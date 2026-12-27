/** What several screens share. */

import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Level, Player } from "../src/protocol.ts";
import { STICKERS, burst } from "./fx.ts";
import { ask, isHost, playerOf, state } from "./net.ts";
import { Aim } from "./kick.tsx";
import { Otter } from "./otter.tsx";
import { hurry } from "./music.ts";
import { sound } from "./sound.ts";

const PATHS = {
	left: "M15 5 8 12 15 19",
	right: "M9 5 16 12 9 19",
	dice: "M5 4H19Q20 4 20 5V19Q20 20 19 20H5Q4 20 4 19V5Q4 4 5 4ZM8.5 8.500V8.510M15.5 8.500V8.510M12 12V12.010M8.5 15.500V15.510M15.5 15.500V15.51",
	loud: "M4 9.500V14.500H8L13 19V5L8 9.500ZM16.5 9Q18.5 12 16.5 15M19 6.500Q22.5 12 19 17.5",
	note: "M9 17.5V5.500L19.500 3.500V15.500M9 9 19.5 7M9 17.500Q9 20 6.500 20T4 18 6.500 15.500 9 17.500ZM19.500 15.500Q19.500 18 17 18T14.500 16 17 13.500 19.500 15.500Z",
	noNote: "M9 13V17.500M19.500 11V15.500M9 7.600V5.500L19.500 3.500V6M9 17.500Q9 20 6.500 20T4 18 6.500 15.500 9 17.500ZM3.500 4 20.500 21",
	mute: "M4 9.500V14.500H8L13 19V5L8 9.500ZM17 9.5 22 14.500M22 9.5 17 14.5",
	out: "M10 4H5V20H10M10 12H20M16 7.5 20.5 12 16 16.5",
	link: "M10 14Q12 16 14 14L19 9Q21 6 18.5 4.500T14 5L12.5 6.500M14 10Q12 8 10 10L5 15Q3 18 5.5 19.500T10 19L11.5 17.5",
	undo: "M8 5 4 9.5 8 14M4.5 9.500H14Q20 10 20 15T14 20H9",
	bin: "M5 7H19M9.5 7V4.500H14.500V7M7 7 8 20H16L17 7",
	fill: "M11 4 19.5 12.5 12 19.5 4.5 12ZM5 12H19M20.5 16Q23 20 20.5 20.5 18 20 20.5 16Z",
	rubber: "M9 19 4 14 13 5 20 12 13 19ZM8.5 9.5 15.5 16.500M7 19.500H20",
	pen: "M5 19 6 14.5 16 4.5 19.5 8 9.5 18Z",
	no: "M6 6 18 18M18 6 6 18",
	yes: "M5 12.5 10 17.5 19.5 7",
	crown: "M4 18V7L8.5 11.5 12 5 15.5 11.5 20 7V18Z",
};

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
	<svg class="icon" viewBox="0 0 24 24" aria-hidden={true} fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d={PATHS[name]} /></svg>
);

interface Press {
	children: ComponentChildren;
	onClick?: () => void;
	class?: string;
	label?: string;
	isOff?: boolean;
	isOn?: boolean;
	type?: "submit" | "button";
}

export const Button = ({ children, onClick, class: name = "", label, isOff, isOn, type = "button" }: Press) => (
	<button type={type} class={`button ${name}`} aria-label={label} title={label} disabled={isOff} aria-pressed={isOn} onClick={() => (sound.tap(), onClick?.())}>{children}</button>
);

/** pluck lets a letter of a word jump and sound as its number tells. */
function pluck(e: PointerEvent, i: number, n: number): void {
	const letter = e.currentTarget as HTMLElement;
	// A finger that slides goes on to the next letters.
	letter.releasePointerCapture?.(e.pointerId);
	const box = letter.getBoundingClientRect();
	burst(box.x + box.width / 2, box.y + box.height / 4, 4, 300);
	sound.pluck(n);
	for (const layer of letter.closest(".word")!.children)
		layer.children[i].animate([{ translate: "0 0", scale: "1.25 0.7" }, { translate: "0 -0.4em", scale: "0.9 1.2", offset: 0.4 }, { translate: "0 0", scale: "1.15 0.85", offset: 0.75 }, { translate: "0 0", scale: "1" }], { duration: 460, easing: "ease-out" });
}

/**
 * Word is a word with an outline, whose letters move one after another. The
 * outlines are all under the letters, so that none covers the next letter.
 * With from, the letters can be played, and it is the number of the first.
 */
export const Word = ({ text, class: name = "", from }: { text: string; class?: string; from?: number }) => (
	<span class={`word ${name}`} aria-label={text} role="img">
		{["line", "ink"].map((layer) => (
			<span class={layer} aria-hidden={true}>
				{[...text].map((c, i) => {
					const play = from === undefined || layer === "line" ? undefined : (e: PointerEvent) => (e.type === "pointerdown" || e.buttons) && pluck(e, i, from + i);
					return <i style={{ "--i": i }} onPointerDown={play} onPointerEnter={play}>{layer === "line" && <svg><text y="1">{c}</text></svg>}{c === " " ? "\u00a0" : c}</i>;
				})}
			</span>
		))}
	</span>
);

interface Choice {
	names: string[];
	value: number;
	label: string;
	isOff?: boolean;
	onPick: (n: number) => void;
}

/** Choices are buttons side by side, one of them chosen. What marks it slides to the next one. */
export const Choices = ({ names, value, label, isOff, onPick }: Choice) => (
	<div class="choices" role="group" aria-label={label} style={{ "--n": names.length, "--at": value }}>
		<i class="thumb" />
		{names.map((name, n) => <button type="button" aria-pressed={n === value} disabled={isOff} onClick={() => (sound.tap(), onPick(n))}>{name}</button>)}
	</div>
);

/** Face is a player's otter in a frame. */
export const Face = ({ player, isAnchor }: { player?: Player; isAnchor?: boolean }) =>
	player ? <span class="frame" style={{ "--fur": player.look.fur }} data-player={isAnchor ? player.id : undefined}><Otter look={player.look} box="bust" /></span> : null;

/** MANY is how many players make the list tighter. */
const MANY = 9;
const RUSHED = 10;
const TICKS = 5;

/** Clock shows how much of the step is left. */
export function Clock() {
	const { view, ends } = state;
	const [, again] = useState(0);
	const told = useRef(0);
	const total = view?.total ?? 0;
	useEffect(() => {
		if (!total) return;
		const timer = setInterval(() => again((n) => n + 1), 200);
		return () => clearInterval(timer);
	}, [ends, total]);
	useEffect(() => () => hurry(false), []);
	if (!total) return null;
	const left = Math.max(0, Math.ceil((ends - performance.now()) / 1000));
	const isRushed = left <= RUSHED && total > 15_000;
	if (left !== told.current) {
		hurry(isRushed);
		told.current = left;
		if (left && left <= TICKS && total > 15_000) sound.tick();
	}
	const part = Math.max(0, Math.min(1, (ends - performance.now()) / total));
	return (
		<span class={`clock ${isRushed ? "rushed" : ""}`} role="timer" aria-label={`${left} sekuntia jäljellä`}>
			<svg viewBox="0 0 40 40" aria-hidden={true}><circle cx="20" cy="20" r="15" pathLength={1} style={{ strokeDashoffset: 1 - part }} /></svg>
			<b class={left > 99 ? "long" : ""}>{left}</b>
		</span>
	);
}

/** Score counts up to the points of a player. */
export function Score({ value }: { value: number }) {
	const [shown, show] = useState(value);
	useEffect(() => {
		if (shown === value) return;
		const timer = setTimeout(() => show(shown + Math.ceil((value - shown) / 6)), 40);
		if (value < shown) show(value);
		return () => clearTimeout(timer);
	}, [shown, value]);
	return <b class="score">{shown}</b>;
}

interface People {
	/** mark tells what to show of a player besides the points. */
	mark?: (p: Player) => ComponentChildren;
	isLit?: (p: Player) => boolean;
	inkOf?: (p: Player) => string | undefined;
	hasScore?: boolean;
}

/** People lists the players, the best first. */
export function People({ mark, isLit, inkOf, hasScore = true }: People) {
	const players = [...state.view!.players];
	if (hasScore) players.sort((a, b) => b.score - a.score);
	return (
		<ul class={`people ${players.length >= MANY ? "many" : ""}`}>
			{players.map((p) => (
				<li key={p.id} class={`${p.isHere ? "" : "away"} ${isLit?.(p) ? "lit" : ""} ${p.id === state.me ? "me" : ""}`} style={{ "--own": inkOf?.(p) }}>
					<Face player={p} isAnchor />
					<span class="name">{p.name}</span>
					{hasScore && <Score value={p.score} />}
					{mark?.(p)}
					<Aim player={p} />
				</li>
			))}
		</ul>
	);
}

/** Stickers are what a player may throw for all to see. */
export const Stickers = () => (
	<div class="stickers" role="group" aria-label="Huuda jotain">
		{STICKERS.map((text, n) => (
			<button type="button" class={`sticker s${n}`} aria-label={text || "Sydän"} onClick={() => ask({ t: "stick", n })}>
				{text || <svg viewBox="-17 -15 34 28" width="26" height="22" aria-hidden={true}><path d="M0 9C-14 0-12-11-5-11-2-11 0-9 0-6 0-9 2-11 5-11 12-11 14 0 0 9Z" fill="currentColor" /></svg>}
			</button>
		))}
	</div>
);

/** Rule shows a button to the host, and to the others who they wait for. */
export const Rule = ({ children, wait }: { children: ComponentChildren; wait: (host: string) => string }) =>
	isHost() ? <div class="rule">{children}</div> : <p class="rule wait">{wait(playerOf(state.view!.host)?.name ?? "isäntä")}</p>;

export const LEVELS: Record<Level, string> = { 0: "Helppo", 1: "Kiperä", 2: "Hurja" };

/** Look links to the page of a word in the dictionary. */
export const Look = ({ word }: { word: string }) => (
	<a class="look" href={`https://s.aapelix.dev/w/${encodeURIComponent(word)}`} target="_blank" rel="noopener">{word}</a>
);
