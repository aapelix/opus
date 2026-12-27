/** What the games have in common. The state of a game is plain data, so that it can be saved. */

import type { Asked, GameView } from "./protocol.ts";
import type { Member, Room } from "./room.ts";
import type { Op } from "./sheet.ts";

export abstract class Game<S extends object = object> {
	readonly room: Room;
	s: S;

	constructor(room: Room, s: S) {
		this.room = room;
		this.s = s;
	}

	abstract start(): void;
	/** due is called when the step ends, or when the room was asked to wake. */
	abstract due(): void;
	abstract hear(m: Member, asked: Asked): void;
	abstract view(m: Member): GameView;
	/** changed is called when someone came or left. */
	abstract changed(): void;

	/** draws is true if a member may make this change to a drawing now. */
	draws(_id: number, _sheet: string, _op: Op): boolean {
		return false;
	}

	/** drew is called when a change was made. */
	drew(_op: Op): void {}

	/** sees is true if a member may see a drawing. */
	sees(_id: number, _sheet: string): boolean {
		return false;
	}
}
