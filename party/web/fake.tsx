/** The screen of Valesaukko. */

import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { FakeView } from "../src/protocol.ts";
import { INKS } from "../src/sheet.ts";
import { Gains, Talk } from "./draw.tsx";
import { burst, middle } from "./fx.ts";
import { ask, playerOf, state } from "./net.ts";
import { Pad } from "./pad.tsx";
import { Clock, Face, Icon, Look, People, Stickers, Word } from "./parts.tsx";
import { sound } from "./sound.ts";

/** SECRET is how long the votes are shown before the fake one is. */
const SECRET = 2800;

const nameOf = (id?: number) => playerOf(id)?.name ?? "Joku";

/** Head is a player's otter on the colour of their lines. */
const Head = ({ game, id }: { game: FakeView; id: number }) => <span class="head" style={{ "--own": INKS[game.inks[id]] }}><Face player={playerOf(id)} /></span>;

const HINTS = {
	true: "Yksi teistä tietää vain aiheen. Vihjaa, mutta älä paljasta liikaa!",
	fake: "Muut tietävät, mitä piirretään. Esitä, että sinäkin tiedät.",
	watch: "Pääset mukaan seuraavalla kierroksella.",
};
const TITLES = { fake: "Olet valesaukko!", watch: "Kierros on kesken" };

/** Role is the card that turns over and tells what this player is. */
const Role = ({ game: { role, word, topic } }: { game: FakeView }) => (
	<div class="cover">
		<div class={`role is-${role}`}>
			<div class="card front">
				<p>Aihe: {topic}</p>
				<h2>{role === "true" ? word : TITLES[role]}</h2>
				<p>{HINTS[role]}</p>
			</div>
			<div class="card back" aria-hidden={true}><Word text="?" /></div>
		</div>
	</div>
);

/** Reveal shows who voted for whom, and after a while who the fake one was. */
function Reveal({ game }: { game: FakeView }) {
	const { votes = {}, fake, isCaught, order } = game;
	const [isOut, out] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => {
			out(true);
			if (isCaught === (fake === state.me)) return sound.bad();
			sound.good();
			burst(...middle(".paper"), 50);
		}, state.ends - performance.now() - state.view!.total + SECRET);
		return () => clearTimeout(timer);
	}, []);
	if (isOut) {
		return (
			<div class="cover sheer">
				<div class="card pop told">
					<p>Valesaukko oli</p>
					<div class="big-face hopping"><Head game={game} id={fake!} /></div>
					<h2>{nameOf(fake)}</h2>
					<p>{isCaught ? "Kiinni jäi! Vielä yksi mahdollisuus: arvaa sana." : "Karkuun pääsi!"}</p>
				</div>
			</div>
		);
	}
	const votersOf = (id: number) => order.filter((voter) => votes[voter] === id);
	const suspects = order.filter((id) => votersOf(id).length).sort((a, b) => votersOf(b).length - votersOf(a).length);
	return (
		<div class="cover sheer">
			<div class="card pop told">
				<h2>{suspects.length ? "Äänet" : "Kukaan ei äänestänyt"}</h2>
				<ul class="tally">
					{suspects.map((id, i) => (
						<li key={id} style={{ "--i": 3 * i }}>
							<Head game={game} id={id} /><span class="name">{nameOf(id)}</span>
							<span class="voters">{votersOf(id).map((voter) => <Head game={game} id={voter} />)}</span>
						</li>
					))}
				</ul>
			</div>
		</div>
	);
}

function endOf({ fake, isCaught, guess, word }: FakeView): string {
	const name = nameOf(fake);
	if (!isCaught) return `${name} huijasi kaikkia!`;
	if (!guess) return `${name} jäi kiinni eikä ehtinyt arvata.`;
	return guess === word ? `${name} jäi kiinni mutta arvasi sanan!` : `${name} jäi kiinni ja arvasi väärin: ${guess}.`;
}

const Result = ({ game }: { game: FakeView }) => (
	<div class="cover sheer">
		<div class="card pop told">
			<p>Sana oli</p>
			<h2><Look word={game.word!} /></h2>
			<p>{endOf(game)}</p>
			<Gains gains={game.gains} />
		</div>
	</div>
);

const Strip = ({ title, children }: { title: ComponentChildren; children?: ComponentChildren }) => (
	<div class="tools strip"><p class="says">{title}</p>{children}</div>
);

/** Below is what is under the paper, when it is not this player's turn to draw. */
function Below({ game }: { game: FakeView }) {
	const { step, artist, turn, all, order, role, vote, options, fake } = game;
	if (step === "draw") {
		return (
			<Strip title={`${nameOf(artist)} piirtää`}>
				<ol class="lines" aria-label={`Viiva ${turn + 1}/${all}`}>
					{Array.from({ length: all }, (_, n) => <li class={n < turn ? "drawn" : n === turn ? "now" : ""} style={{ "--own": INKS[game.inks[order[n % order.length]]] }} />)}
				</ol>
			</Strip>
		);
	}
	if (step === "vote" && role !== "watch") {
		return (
			<Strip title={role === "fake" ? "Äänestä jotakuta toista!" : "Kuka on valesaukko?"}>
				<div class="suspects">
					{order.filter((id) => id !== state.me).map((id) => (
						<button type="button" class="suspect" aria-pressed={id === vote} onClick={() => (sound.tap(), ask({ t: "vote", id }))}>
							<Head game={game} id={id} /><span class="name">{nameOf(id)}</span>
						</button>
					))}
				</div>
			</Strip>
		);
	}
	if (step === "guess") {
		const isMine = fake === state.me;
		return (
			<Strip title={isMine ? "Mikä sana oli?" : `${nameOf(fake)} arvaa sanaa…`}>
				<div class="options">
					{options.map((word, n) => <button type="button" class="option" disabled={!isMine} onClick={() => (sound.tap(), ask({ t: "choose", n }))}>{word}</button>)}
				</div>
			</Strip>
		);
	}
	return <Strip title={step === "vote" ? "Muut äänestävät" : ""}><Stickers /></Strip>;
}

export function Fake({ game }: { game: FakeView }) {
	const { step, artist, voted, inks, role, word, topic, turn } = game;
	const isMine = step === "draw" && artist === state.me;
	return (
		<main class="draw fake">
			<div class="top-row">
				<Clock />
				<p class="letters subject"><small>Aihe: {topic}</small>{word ?? (role === "watch" ? "Katselet tätä kierrosta" : "Et tiedä sanaa")}</p>
				<span class="level">{game.round + 1}/{game.rounds}</span>
			</div>
			<People
				inkOf={(p) => INKS[inks[p.id]]}
				isLit={(p) => p.id === artist}
				mark={(p) => p.id === artist ? <span class="mark"><Icon name="pen" /></span> : step === "vote" && voted.includes(p.id) ? <span class="mark pop"><Icon name="yes" /></span> : null}
			/>
			<Pad sheet={game.sheet} canDraw={isMine} line={{ ink: inks[state.me!], turn }}>
				{step === "deal" && <Role game={game} />}
				{step === "reveal" && <Reveal game={game} />}
				{step === "show" && <Result game={game} />}
			</Pad>
			{!isMine && <Below game={game} />}
			<Talk placeholder="Sano jotain" isGuess={false} />
		</main>
	);
}
