/** The screens of Rikkinäinen puhelin. */

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { idea } from "../src/ideas.ts";
import { TEXT_MAX, type Page, type PhoneView } from "../src/protocol.ts";
import { ask, isHost, playerOf, state } from "./net.ts";
import { Pad } from "./pad.tsx";
import { Button, Clock, Face, Icon, People, Rule, Stickers } from "./parts.tsx";
import { sound } from "./sound.ts";

const OFTEN = 250;

/** Write is the field for a sentence. What is in it is sent as it is typed, so that it is there when the time ends. */
function Write({ game, isDone }: { game: PhoneView; isDone: boolean }) {
	const isFirst = game.task === "write";
	const [text, type] = useState(game.text ?? "");
	const field = useRef<HTMLTextAreaElement>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const change = (text: string) => {
		type(text);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => ask({ t: "text", text }), OFTEN);
	};
	const finish = () => {
		if (!isDone && !text.trim()) return field.current?.focus();
		clearTimeout(timer.current);
		if (!isDone) ask({ t: "text", text });
		ask({ t: "done", isDone: !isDone });
	};
	useEffect(() => {
		if (matchMedia("(pointer: fine)").matches) field.current?.focus();
		return () => clearTimeout(timer.current);
	}, []);
	return (
		<div class={`writing ${isFirst ? "card" : ""}`}>
			{isFirst && <h2>Keksi hassu lause</h2>}
			<textarea
				ref={field} class="field" rows={2} value={text} maxLength={TEXT_MAX} disabled={isDone} enterkeyhint="done"
				placeholder={isFirst ? "Esimerkiksi: mummo ajaa mopolla avaruudessa" : "Mitä kuvassa tapahtuu?"} aria-label={isFirst ? "Lause" : "Kerro, mitä näet"}
				onInput={(e) => change(e.currentTarget.value)}
				onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), finish())}
			/>
			<div class="actions">
				{isFirst && <Button isOff={isDone} onClick={() => change(idea(Math.random))}><Icon name="dice" />Arvo</Button>}
				<Done game={game} isDone={isDone} onClick={finish} />
			</div>
		</div>
	);
}

/** Done has the button for those who are ready. The host may also end the stories here, once there is something to read. */
const Done = ({ game: { step, steps }, isDone, onClick }: { game: PhoneView; isDone: boolean; onClick: () => void }) => (
	<>
		<Button class={isDone ? "" : "yes"} onClick={onClick}>{isDone ? "Muokkaa vielä" : <><Icon name="yes" />Valmis</>}</Button>
		{isHost() && step > 1 && step + 1 < steps && <Button class="plain" onClick={() => ask({ t: "next" })}>Viimeinen sivu</Button>}
	</>
);

const TITLES = { write: "Kirjoita", draw: "Piirrä", tell: "Kerro, mitä näet", wait: "Peli on kesken" };

function Make({ game }: { game: PhoneView }) {
	const { task, step, steps, from, sheet = "" } = game;
	const isDone = game.done.includes(state.me!);
	return (
		<main class={`make is-${task}`}>
			<div class="top-row">
				<Clock />
				<p class="letters">{task === "draw" ? <q>{from?.text}</q> : TITLES[task as keyof typeof TITLES]}</p>
				<span class="level">{step + 1}/{steps}</span>
			</div>
			<People hasScore={false} isLit={(p) => game.done.includes(p.id)} mark={(p) => game.done.includes(p.id) && <span class="mark pop"><Icon name="yes" /></span>} />
			{task === "wait" && <p class="card note">Pääset mukaan, kun seuraava peli alkaa.</p>}
			{task === "draw" && (
				<>
					<Pad key="mine" sheet={sheet} canDraw={!isDone} />
					<div class="actions"><Done game={game} isDone={isDone} onClick={() => ask({ t: "done", isDone: !isDone })} /></div>
				</>
			)}
			{task === "tell" && <Pad key="theirs" sheet={from!.sheet!} />}
			{(task === "write" || task === "tell") && <Write key={step} game={game} isDone={isDone} />}
		</main>
	);
}

function Leaf({ page, isNew }: { page: Page; isNew: boolean }) {
	const by = playerOf(page.by);
	return (
		<li class={`leaf ${page.sheet ? "drawn" : "spoken"}`}>
			<Face player={by} isAnchor={isNew} />
			<div class="bubble">
				<small>{by?.name ?? "Joku"} {page.sheet ? "piirsi" : "kirjoitti"}</small>
				{page.sheet ? <Pad sheet={page.sheet} isPlayed /> : <p>{page.text}</p>}
			</div>
			{page.laughs.length > 0 && <b class="laughs pop" key={page.laughs.length}>HAH ×{page.laughs.length}</b>}
		</li>
	);
}

function Album({ game }: { game: PhoneView }) {
	const { pages, book, books, owner, steps } = game;
	const end = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		end.current!.scrollIntoView({ behavior: "smooth", block: "end" });
	}, [pages.length, book]);
	const isLast = pages.length === steps;
	return (
		<main class="album">
			<div class="top-row"><p class="letters">{playerOf(owner)?.name ?? "Joku"} aloitti</p><span class="level">{book + 1}/{books}</span></div>
			<ol class="leaves">{pages.map((page, i) => <Leaf key={`${book}.${i}`} page={page} isNew={i === pages.length - 1} />)}</ol>
			<div class="dock">
				<Button class="big laugh" onClick={() => (sound.laugh(), ask({ t: "laugh" }))}>HAH!</Button>
				<Rule wait={(host) => `${host} kääntää sivua.`}>
					<Button class="big yes" onClick={() => ask({ t: "next" })}>{!isLast ? "Seuraava" : book + 1 < books ? "Seuraava tarina" : "Loppu"}</Button>
				</Rule>
				<Stickers />
			</div>
			<div ref={end} class="end" />
		</main>
	);
}

export const Phone = ({ game }: { game: PhoneView }) => (game.task === "album" ? <Album game={game} /> : <Make game={game} />);
