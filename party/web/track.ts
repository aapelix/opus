/** Tells of the games that are played. The code of a room lets anyone in, so it is told to no one. */

import { event } from "../../sana/web/ts/event.ts";
import { watch } from "../../sana/web/ts/watch.ts";
import type { View } from "../src/protocol.ts";

const { origin } = location;

function place() {
	const pathname = location.pathname === "/" ? "/" : "/huone";
	return { pathname, href: origin + pathname };
}

/** played tells when a game starts and ends. Only the host does, so that each game is told of once. */
export function played(before: View | undefined, { stage, mode, players, host, options }: View, me?: number): void {
	if (!before || before.stage === stage || host !== me) return;
	const about = { game: mode, players: players.filter((p) => p.isHere).length, ...options };
	if (stage === "game") event("game started", about, place());
	if (stage === "end") event("game finished", about, place());
}

watch(place, document.referrer.startsWith(origin) ? `${origin}/` : document.referrer);
