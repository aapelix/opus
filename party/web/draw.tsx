/** The screen of Piirrä ja arvaa. */

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { DrawView } from "../src/protocol.ts";
import { TEXT_MAX } from "../src/protocol.ts";
import { ask, playerOf, state } from "./net.ts";
import { Pad } from "./pad.tsx";
import { Button, Clock, Face, Icon, LEVELS, Look, People } from "./parts.tsx";
import { sound } from "./sound.ts";

const TIMES_MORE = ["×1", "×1,5", "×2"];

/** LONG is how many letters fit on a line of a phone. */
const LONG = 14;

/** Letters shows the word, with lines for what is not known. */
function Letters({ word }: { word: string }) {
	return (
		<p class={`letters ${word.length > LONG ? "long" : ""}`} aria-label={word.replaceAll("_", "tyhjä ")}>
			{word.split(" ").map((part) => (
				<span class={part.includes("_") ? "part" : "part whole"}>
					{[...part].map((c) => <i key={c} class={c === "_" ? "gap" : "pop"}>{c === "_" ? "" : c}</i>)}
					<sup>{[...part].length}</sup>
				</span>
			))}
		</p>
	);
}

/** Talk is what has been said and guessed. */
export function Talk({ placeholder, isGuess }: { placeholder: string; isGuess: boolean }) {
	const [text, type] = useState("");
	const list = useRef<HTMLUListElement>(null);
	const field = useRef<HTMLInputElement>(null);
	const { lines } = state;
	useLayoutEffect(() => {
		list.current!.scrollTop = list.current!.scrollHeight;
	}, [lines.at(-1)?.key]);
	useEffect(() => {
		if (isGuess && matchMedia("(pointer: fine)").matches) field.current?.focus();
	}, [isGuess]);
	return (
		<section class="talk">
			<ul ref={list} aria-live="polite">
				{lines.map(({ key, id, text, tone }) => <li key={key} class={tone}>{id !== undefined && <b>{playerOf(id)?.name ?? "Joku"} </b>}{text}</li>)}
			</ul>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					if (!text.trim()) return;
					sound.key();
					ask({ t: "say", text });
					type("");
				}}
			>
				<input ref={field} class="field" value={text} maxLength={TEXT_MAX} placeholder={placeholder} aria-label={placeholder} autocomplete="off" autocapitalize="off" spellcheck={false} enterkeyhint="send" onInput={(e) => type(e.currentTarget.value)} />
				<Button type="submit" class="round" label="Lähetä"><Icon name="right" /></Button>
			</form>
		</section>
	);
}

function Choose({ game }: { game: DrawView }) {
	const artist = playerOf(game.artist);
	if (!game.words) {
		return (
			<div class="cover">
				<div class="big-face hopping"><Face player={artist} /></div>
				<p class="says">{artist?.name} valitsee sanaa…</p>
			</div>
		);
	}
	return (
		<div class="cover">
			<p class="says">Sinä piirrät! Valitse sana.</p>
			<div class="deal">
				{game.words.map(([word, level], n) => (
					<button type="button" class={`choice l${level}`} style={{ "--i": n }} onClick={() => (sound.pop(level * 3), ask({ t: "choose", n }))}>
						<small>{LEVELS[level]}</small>
						<b>{word}</b>
						<small><span>Pisteet </span>{TIMES_MORE[level]}</small>
					</button>
				))}
			</div>
		</div>
	);
}

/** Gains lists who got points, the most first. */
export const Gains = ({ gains }: { gains: Record<number, number> }) => (
	<ul>
		{Object.entries(gains).sort((a, b) => b[1] - a[1]).map(([id, n], i) => <li key={id} style={{ "--i": i }}><Face player={playerOf(Number(id))} /><span class="name">{playerOf(Number(id))?.name}</span><b>+{n}</b></li>)}
	</ul>
);

function Told({ game }: { game: DrawView }) {
	return (
		<div class="cover sheer">
			<div class="card pop told">
				<p>Sana oli</p>
				<h2><Look word={game.word} /></h2>
				{Object.keys(game.gains).length ? <Gains gains={game.gains} /> : <p>Kukaan ei keksinyt. Hyvin piirretty silti!</p>}
			</div>
		</div>
	);
}

export function Draw({ game }: { game: DrawView }) {
	const isArtist = game.artist === state.me;
	const isDrawing = game.step === "draw";
	const say = isArtist ? "Sinä piirrät" : game.knows ? "Oikein! Juttele" : isDrawing ? "Kirjoita arvaus" : "Sano jotain";
	return (
		<main class={`draw ${isArtist ? "artist" : ""}`}>
			<div class="top-row">
				<Clock />
				{game.word ? <Letters word={game.word} /> : <p class="letters">Kierros {game.round + 1}/{game.rounds}</p>}
				{isDrawing && <span class={`level l${game.level}`}>{LEVELS[game.level]}</span>}
			</div>
			<People
				isLit={(p) => game.solved.includes(p.id)}
				mark={(p) => p.id === game.artist ? <span class="mark"><Icon name="pen" /></span> : game.solved.includes(p.id) ? <span class="mark pop"><Icon name="yes" /></span> : null}
			/>
			<Pad sheet={game.sheet} canDraw={isArtist && isDrawing}>
				{game.step === "choose" && <Choose game={game} />}
				{game.step === "show" && <Told game={game} />}
			</Pad>
			<Talk placeholder={say} isGuess={!isArtist && isDrawing} />
		</main>
	);
}
