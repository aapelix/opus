/** The connection to a room, and what this browser knows of it. */

import type { Asked, Look, Told, View } from "../src/protocol.ts";
import { recall, store } from "../../sana/web/ts/dom.ts";

export interface Line {
	key: number;
	id?: number;
	text: string;
	tone: Extract<Told, { t: "said" }>["tone"];
}

export type Bye = Extract<Told, { t: "bye" }>["why"];

interface State {
	code?: string;
	me?: number;
	view?: View;
	/** ends is when the step does, by performance.now(). */
	ends: number;
	lines: Line[];
	isLost: boolean;
	bye?: Bye;
	/** aim is the player whom the host is about to kick. */
	aim?: number;
}

export interface Own {
	name: string;
	look: Look;
}

const LINES_MAX = 50;
const WAITS = [300, 800, 2000, 4000];

export const state: State = { ends: 0, lines: [], isLost: false };

type Hear<T extends Told["t"]> = (told: Extract<Told, { t: T }>) => void;
type Ear = (told: never) => void;
const ears = new Map<string, Set<Ear>>();

/** on calls f when the room tells something, until what it returns is called. */
export function on<T extends Told["t"]>(t: T, f: Hear<T>): () => void {
	const all = ears.get(t) ?? new Set();
	ears.set(t, all.add(f));
	return () => void all.delete(f);
}

let changed = () => {};
/** onChange sets what draws the page when the state changes. */
export const onChange = (f: () => void) => void (changed = f);

export function set(patch: Partial<State>): void {
	Object.assign(state, patch);
	changed();
}

let socket: WebSocket | undefined;
let tries = 0;
let lines = 0;
let own: Own;
let retry: ReturnType<typeof setTimeout>;

export function ask(asked: Asked): void {
	if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(asked));
}

const keyName = (code: string) => `kekkerit-${code}`;

function sessionKey(code: string, key?: string): string | undefined {
	try {
		if (key) sessionStorage.setItem(keyName(code), key);
		return sessionStorage.getItem(keyName(code)) ?? undefined;
	} catch {}
}

/** connect joins a room, as the player this browser was in it if it was. */
export function connect(code: string, as: Own): void {
	own = as;
	clearTimeout(retry);
	const url = new URL(`/api/huone/${code}`, location.href);
	url.protocol = url.protocol.replace("http", "ws");
	const ws = (socket = new WebSocket(url));
	ws.onopen = () => {
		const mine = sessionKey(code);
		ask({ t: "hello", ...own, key: mine ?? recall<string>(keyName(code)), isSure: !!mine });
	};
	ws.onmessage = ({ data }) => {
		if (ws === socket) hear(code, JSON.parse(data));
	};
	ws.onclose = () => {
		if (ws !== socket) return;
		socket = undefined;
		if (state.bye) return;
		set({ code, isLost: true });
		retry = setTimeout(() => connect(code, own), WAITS[Math.min(tries++, WAITS.length - 1)]);
	};
}

export function leave(): void {
	const ws = socket;
	socket = undefined;
	clearTimeout(retry);
	ws?.close();
	set({ code: undefined, me: undefined, view: undefined, lines: [], isLost: false, bye: undefined });
}

/** rename changes how this player looks, now and when joining again. */
export function rename(as: Own): void {
	own = as;
	ask({ t: "me", ...as });
}

function hear(code: string, told: Told): void {
	if (told.t === "welcome") {
		tries = 0;
		sessionKey(code, told.key);
		store(keyName(code), told.key);
		set({ code, me: told.you, isLost: false });
	} else if (told.t === "bye") {
		set({ code, bye: told.why, view: undefined });
		socket?.close();
	} else if (told.t === "said") {
		say(told);
	}
	for (const f of ears.get(told.t) ?? []) f(told as never);
}

export function say({ id, text, tone }: Omit<Line, "key">): void {
	set({ lines: [...state.lines.slice(1 - LINES_MAX), { key: ++lines, id, text, tone }] });
}

/** open makes a room and gives its code. */
export async function open(): Promise<string> {
	const res = await fetch("/api/huone", { method: "POST" });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return (await res.json()).code;
}

export const isHost = () => state.view?.host === state.me;
export const playerOf = (id?: number) => state.view?.players.find((p) => p.id === id);
