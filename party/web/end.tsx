/** The podium. */

import { LEAST } from "../src/protocol.ts";
import { ask, playerOf, state } from "./net.ts";
import { Otter } from "./otter.tsx";
import { Button, Face, Rule, Stickers, Word } from "./parts.tsx";

/** ORDER is where the best three stand, from left to right. */
const ORDER = [1, 0, 2];

export function End() {
	const { players, mode } = state.view!;
	const unit = mode === "phone" ? "naurua" : "p";
	const best = [...players].sort((a, b) => b.score - a.score);
	const here = players.filter((p) => p.isHere).length;
	return (
		<main class="end-screen">
			<h2 class="winner"><Word text={best[0].score ? `${best[0].name} voitti!` : "Se oli siinä!"} /></h2>
			<ol class="podium">
				{ORDER.filter((i) => best[i]).map((i) => (
					<li key={best[i].id} class={`place p${i}`} data-player={best[i].id}>
						<div class="figure hopping"><Otter look={best[i].look} /></div>
						<div class="block"><b>{i + 1}</b><span class="name">{best[i].name}</span><span>{best[i].score} {unit}</span></div>
					</li>
				))}
			</ol>
			{best.length > 3 && <ol class="rest" start={4}>{best.slice(3).map((p) => <li key={p.id}><Face player={playerOf(p.id)} isAnchor /><span class="name">{p.name}</span><b>{p.score}</b></li>)}</ol>}
			<Stickers />
			<Rule wait={(host) => `${host} päättää, mitä pelataan seuraavaksi.`}>
				<Button class="big yes" isOff={here < LEAST[mode]} onClick={() => ask({ t: "start" })}>Uudestaan!</Button>
				<Button class="big" onClick={() => ask({ t: "stop" })}>Vaihda peliä</Button>
			</Rule>
		</main>
	);
}
