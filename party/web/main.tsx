/** Starts the page, and turns what the room tells into screens, sounds and effects. */

import { render } from "preact";
import { useState } from "preact/hooks";
import { recall, store } from "../../sana/web/ts/dom.ts";
import type { View } from "../src/protocol.ts";
import { Draw } from "./draw.tsx";
import { End } from "./end.tsx";
import { Fake } from "./fake.tsx";
import { anyLook } from "./dress.tsx";
import { atPlayer, burst, iris, middle, rain, stick } from "./fx.ts";
import { Home } from "./home.tsx";
import { Lobby } from "./lobby.tsx";
import { Kick } from "./kick.tsx";
import { ask, connect, isHost, leave, on, onChange, open, set, state, type Bye, type Own } from "./net.ts";
import { Otter } from "./otter.tsx";
import { Button, Icon } from "./parts.tsx";
import { Phone } from "./phone.tsx";
import { hear, heard, setMood, sound } from "./sound.ts";
import { played } from "./track.ts";

const OWN = "kekkerit-oma";
/** FANFARE is how many seconds the end is without music, for the sounds of the podium. */
const FANFARE = 3.2;
const LOGO = { fur: 0, hat: 0, face: 0, thing: 0 };
const BYES: Record<Bye, string> = {
	none: "Tätä huonetta ei ole enää. Tee uusi!",
	full: "Huone on täynnä.",
	kicked: "Isäntä poisti sinut huoneesta.",
	moved: "Jatkoit peliä toisessa välilehdessä.",
};

const codeOf = () => decodeURIComponent(location.pathname.slice(1)).toLowerCase() || undefined;

/** sceneOf names what fills the screen. When it changes, the iris closes and opens. */
function sceneOf(view?: View): string {
	const game = view?.stage === "game" ? view.game : undefined;
	if (!game) return view?.stage ?? "home";
	if (game.mode === "draw") return `draw ${game.round} ${game.artist}`;
	if (game.mode === "fake") return `fake ${game.round}`;
	return game.task === "album" ? `album ${game.book}` : `phone ${game.step}`;
}

const worldOf = (view?: View) => (view?.stage === "game" ? view.mode : (view?.stage ?? "home"));

let held: { view: View; ends: number } | undefined;
let shown: View | undefined;

on("view", ({ view }) => {
	const next = { view, ends: performance.now() + view.left };
	const before = shown;
	shown = view;
	played(before, view, state.me);
	if (held) return void (held = next);
	if (sceneOf(before) === sceneOf(view)) {
		set(next);
		return cue(before, view);
	}
	held = next;
	sound.close();
	iris(() => {
		const { view, ends } = held!;
		held = undefined;
		if (!state.code || state.bye) return;
		set({ view, ends, ...(before?.stage !== view.stage && { lines: [] }) });
		sound.open();
		enter(view);
	});
});

/** enter is for when a new screen opens. */
function enter({ stage, game }: View): void {
	if (stage === "end") {
		sound.drum();
		setTimeout(() => (sound.win(), rain()), 1500);
	}
	if (game?.mode === "phone" && game.task === "album") sound.pop();
}

/** cue plays what goes with a change on the same screen. */
function cue(before: View | undefined, after: View): void {
	if (!before) return;
	const [old, now] = [before.players.filter((p) => p.isHere).length, after.players.filter((p) => p.isHere).length];
	if (now > old) sound.join();
	if (now < old) sound.leave();
	if (after.stage === "lobby") {
		if (before.mode !== after.mode) {
			burst(...middle(`.to-${after.mode}`), 18);
			if (!isHost()) sound.pop(3);
		}
		for (const { id, look } of after.players) {
			const old = before.players.find((p) => p.id === id)?.look;
			if (old && Object.entries(look).some(([part, n]) => old[part as keyof typeof old] !== n)) burst(...atPlayer(id), 9, 380);
		}
	}
	const [a, b] = [before.game, after.game];
	if (a?.mode === "draw" && b?.mode === "draw") {
		for (const id of b.solved.slice(a.solved.length)) {
			if (id === state.me) sound.good();
			else sound.pop(b.solved.length * 2);
			burst(...atPlayer(id), id === state.me ? 40 : 18);
		}
		if (b.step === "show" && a.step !== "show") b.solved.length ? sound.win() : sound.bad();
		if (b.step === "draw" && a.step === "choose") sound.pop(7);
	} else if (a?.mode === "phone" && b?.mode === "phone") {
		if (b.done.length > a.done.length) sound.pop(b.done.length * 2);
		if (b.pages.length > a.pages.length) sound.pop(b.pages.length * 2);
	} else if (a?.mode === "fake" && b?.mode === "fake") {
		if (b.step === "draw" && b.turn !== a.turn || a.step === "deal" && b.step === "draw") b.artist === state.me ? sound.join() : sound.key();
		if (b.voted.length > a.voted.length) sound.pop(b.voted.length * 2);
		if (b.step === a.step) return;
		if (b.step === "vote") sound.alarm();
		if (b.step === "reveal") sound.drum();
		if (b.step === "show") b.gains[state.me!] ? sound.win() : sound.bad();
	}
}

on("stick", ({ id, n }) => (stick(n, ...atPlayer(id)), sound.pop(n * 2)));
on("laugh", ({ id }) => {
	const [x, y] = [innerWidth * (0.15 + ((id * 0.37) % 0.7)), innerHeight * 0.75];
	stick(0, x, y);
	if (id !== state.me) sound.laugh();
});
on("said", ({ tone }) => {
	if (tone === "chat") sound.key();
	if (tone === "near") sound.near();
});

/** Leave asks once more on the way out of a game. */
function Leave({ onLeave }: { onLeave: () => void }) {
	const [isSure, sure] = useState(false);
	const isPlaying = state.view?.stage === "game";
	const press = () => {
		if (!isPlaying || isSure) return onLeave();
		sure(true);
		setTimeout(() => sure(false), 2500);
	};
	return <Button class={isSure ? "no" : "round"} label="Lähde huoneesta" onClick={press}>{isSure ? "Lähdetkö?" : <Icon name="out" />}</Button>;
}

/** Volume has a button for the music and another for the sounds. */
function Volume() {
	const [, again] = useState(0);
	const flip = (what: keyof typeof heard) => () => (hear(what, !heard[what]), again((n) => n + 1));
	const { music, sounds } = heard;
	return (
		<div class="volume">
			<Button class={`round ${music ? "" : "quiet"}`} label={music ? "Musiikki pois" : "Musiikki päälle"} onClick={flip("music")}><Icon name={music ? "note" : "noNote"} /></Button>
			<Button class={`round ${sounds ? "" : "quiet"}`} label={sounds ? "Äänet pois" : "Äänet päälle"} onClick={flip("sounds")}><Icon name={sounds ? "loud" : "mute"} /></Button>
		</div>
	);
}

function Bar({ onLeave }: { onLeave: () => void }) {
	return (
		<header class="bar">
			<span class="brand"><Otter look={LOGO} box="bust" />{state.view?.stage !== "lobby" && <b>{state.code}</b>}</span>
			{isHost() && state.view?.stage === "game" && <Button class="plain" onClick={() => ask({ t: "stop" })}>Lopeta peli</Button>}
			<Volume />
			<Leave onLeave={onLeave} />
		</header>
	);
}

function App() {
	const [own, setOwn] = useState<Own>(() => recall<Own>(OWN) ?? { name: "", look: anyLook() });
	const [isBusy, busy] = useState(false);
	const [problem, fail] = useState<string>();
	const { view, code, bye, isLost } = state;

	const keep = (own: Own) => (setOwn(own), store(OWN, own));
	const join = (code: string) => {
		history.pushState(null, "", `/${encodeURIComponent(code)}`);
		set({ bye: undefined });
		fail(undefined);
		connect(code, own);
	};
	const make = async () => {
		busy(true);
		try {
			join(await open());
		} catch (error) {
			console.error(error);
			fail("Huonetta ei saatu tehtyä. Yritä hetken päästä uudestaan.");
		}
		busy(false);
	};
	const out = () => {
		leave();
		shown = undefined;
		history.pushState(null, "", "/");
	};

	const world = worldOf(view);
	document.body.dataset.world = world;
	setMood(world === "home" ? "lobby" : world, world === "end" ? FANFARE : undefined);
	if (!view) {
		const asked = bye === "none" ? undefined : codeOf();
		return <Home own={own} code={asked} isBusy={isBusy || (!!code && !bye)} problem={problem ?? (bye && BYES[bye])} onOwn={keep} onOpen={make} onJoin={join} volume={<Volume />} />;
	}
	const { stage, game } = view;
	return (
		<>
			<Bar onLeave={out} />
			{stage === "lobby" && <Lobby own={own} onOwn={keep} />}
			{stage === "end" && <End />}
			{stage === "game" && game?.mode === "draw" && <Draw game={game} />}
			{stage === "game" && game?.mode === "phone" && <Phone game={game} />}
			{stage === "game" && game?.mode === "fake" && <Fake game={game} />}
			<Kick />
			{isLost && <p class="toast" role="status">Yhteys katkesi. Yhdistetään uudestaan…</p>}
		</>
	);
}

const root = document.getElementById("app")!;
const draw = () => render(<App />, root);
onChange(draw);
draw();

/** The keyboard of a phone covers a part of the page on some, and then the page has to fit in what is left. */
const SHORT = 500;
function fit(): void {
	const { height } = visualViewport!;
	const { documentElement: html } = document;
	html.style.setProperty("--tall", `${height}px`);
	html.toggleAttribute("data-short", height < SHORT && matchMedia("(pointer: coarse)").matches);
	if (html.hasAttribute("data-short")) scrollTo(0, 0);
}
visualViewport?.addEventListener("resize", fit);
if (visualViewport) fit();

addEventListener("popstate", () => {
	leave();
	shown = undefined;
	draw();
});

// A reload in a room goes back to it at once.
const code = codeOf();
const isIn = (() => {
	try {
		return !!code && !!sessionStorage.getItem(`kekkerit-${code}`);
	} catch {
		return false;
	}
})();
if (code && isIn) connect(code, recall<Own>(OWN) ?? { name: "", look: anyLook() });

