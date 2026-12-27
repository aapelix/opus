/** What the host uses to throw a player out of the room. */

import { useEffect, useRef, useState } from "preact/hooks";
import type { Player } from "../src/protocol.ts";
import { burst, middle } from "./fx.ts";
import { ask, isHost, playerOf, set, state } from "./net.ts";
import { Otter } from "./otter.tsx";
import { Button, Icon } from "./parts.tsx";
import { sound } from "./sound.ts";

/** FLIGHT is how long the otter flies before it is gone, as in the styles. */
const FLIGHT = 520;

/** Aim is the small button on a player that the host may kick. */
export const Aim = ({ player: { id, name } }: { player: Player }) =>
	isHost() && id !== state.me ? (
		<button type="button" class="aim" aria-label={`Poista ${name}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => (sound.tap(), set({ aim: id }))}><Icon name="no" /></button>
	) : null;

/** Kick asks once more, and then lets the otter fly. */
export function Kick() {
	const dialog = useRef<HTMLDialogElement>(null);
	const [isFlying, fly] = useState(false);
	const player = isHost() ? playerOf(state.aim) : undefined;
	const id = player?.id;
	useEffect(() => {
		fly(false);
		if (id) dialog.current!.showModal();
	}, [id]);
	if (!player) return null;
	const kick = () => {
		if (isFlying) return;
		fly(true);
		sound.kick();
		burst(...middle(".kicked"), 24);
		setTimeout(() => ask({ t: "kick", id: player.id }), FLIGHT);
	};
	return (
		<dialog ref={dialog} class="card kick" onClose={() => set({ aim: undefined })}>
			<div class={`kicked ${isFlying ? "flying" : ""}`}><Otter look={player.look} /></div>
			<h2>Potkitaanko {player.name} ulos?</h2>
			<p>Samaan huoneeseen ei pääse enää takaisin.</p>
			<div class="actions">
				<Button isOff={isFlying} onClick={() => dialog.current!.close()}>Ei sittenkään</Button>
				<Button class="no" isOff={isFlying} onClick={kick}>Potki!</Button>
			</div>
		</dialog>
	);
}
