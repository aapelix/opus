import { DurableObject } from "cloudflare:workers";
import { pick } from "../../party/src/ideas.ts";
import type { Asked, Told } from "../../party/src/protocol.ts";
import { isMode, Room, type Kept, type Wires } from "../../party/src/room.ts";
import type { Stroke } from "../../party/src/sheet.ts";
import { DRAWN } from "../../party/src/words.ts";

const LONGEST = 1 << 14;
/** A browser may send so many messages at once, and so many a second after that. */
const BURST = 150;
const PER_SECOND = 60;
const SHEET = "sheet:";
const CODE = /^[a-z]{3,6}\d\d$/;
const CODES = 8;
const NAMES = DRAWN[0].filter((w) => /^[a-z]{3,6}$/.test(w));

interface Env {
	TABLES: DurableObjectNamespace<Table>;
	OPENS: RateLimit;
}

/** Table keeps a room: it wires the browsers to it, saves it and wakes it. */
export class Table extends DurableObject<Env> implements Wires {
	room?: Room;
	saved = new Set<string>();
	wakesAt?: number;
	sockets = new Map<number, WebSocket>();
	/** last is what was told last, as most is told to everyone. */
	last?: { told: Told; text: string };
	budgets = new WeakMap<WebSocket, { left: number; at: number }>();

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		for (const ws of ctx.getWebSockets()) {
			const id = this.idOf(ws);
			if (id !== undefined) this.sockets.set(id, ws);
		}
		const { kv } = ctx.storage;
		const kept = kv.get<Kept>("room");
		// A room whose game has been removed since is as good as none.
		if (!kept || !isMode(kept.mode)) return;
		const sheets = Array.from(kv.list<Stroke[]>({ prefix: SHEET }), ([key, strokes]): [string, Stroke[]] => [key.slice(SHEET.length), strokes]);
		this.saved = new Set(sheets.map(([id]) => id));
		this.room = new Room(this, kept, new Map(sheets));
	}

	now = () => Date.now();
	random = () => Math.random();
	key = () => crypto.randomUUID();

	/** open makes the room, unless there is one. */
	async open(): Promise<boolean> {
		if (this.room) return false;
		this.room = new Room(this);
		this.room.kept.emptyAt = Date.now();
		this.room.show();
		await this.settle();
		return true;
	}

	async fetch(): Promise<Response> {
		const [client, server] = Object.values(new WebSocketPair());
		this.ctx.acceptWebSocket(server);
		if (!this.room) this.close(server, "none");
		return new Response(null, { status: 101, webSocket: client });
	}

	idOf(ws: WebSocket): number | undefined {
		return ws.deserializeAttachment() ?? undefined;
	}

	/** tie gives a browser to a member. */
	tie(ws: WebSocket, id: number): void {
		ws.serializeAttachment(id);
		this.sockets.set(id, ws);
	}

	untie(ws: WebSocket): number | undefined {
		const id = this.idOf(ws);
		ws.serializeAttachment(null);
		if (id !== undefined) this.sockets.delete(id);
		return id;
	}

	tell(ws: WebSocket, told: Told): void {
		if (this.last?.told !== told) this.last = { told, text: JSON.stringify(told) };
		try {
			ws.send(this.last.text);
		} catch {
			// It is closing, and webSocketClose comes.
		}
	}

	send(id: number, told: Told): void {
		const ws = this.sockets.get(id);
		if (ws) this.tell(ws, told);
	}

	close(ws: WebSocket, why: Extract<Told, { t: "bye" }>["why"]): void {
		this.tell(ws, { t: "bye", why });
		this.untie(ws);
		ws.close(1000, why);
	}

	drop(id: number, why: "kicked" | "moved"): void {
		const ws = this.sockets.get(id);
		if (ws) this.close(ws, why);
	}

	/** mayAsk is false for a browser that sends far more than ours would. */
	mayAsk(ws: WebSocket): boolean {
		const now = Date.now();
		const { left, at } = this.budgets.get(ws) ?? { left: BURST, at: now };
		const budget = { left: Math.min(BURST, left + ((now - at) / 1000) * PER_SECOND) - 1, at: now };
		this.budgets.set(ws, budget);
		return budget.left > 0;
	}

	async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const { room } = this;
		if (!room) return this.close(ws, "none");
		if (typeof message !== "string" || message.length > LONGEST || !this.mayAsk(ws)) return ws.close(1008, "too much");
		let asked: Asked | null;
		try {
			asked = JSON.parse(message);
		} catch {
			return ws.close(1007, "not JSON");
		}
		if (typeof asked !== "object" || !asked) return;
		const id = this.idOf(ws);
		if (id !== undefined) room.hear(id, asked);
		else if (asked.t === "hello") {
			if (room.isBarred(asked.key)) return this.close(ws, "kicked");
			if (!room.join(asked, (id) => this.tie(ws, id))) return this.close(ws, "full");
		}
		await this.settle();
	}

	async webSocketClose(ws: WebSocket): Promise<void> {
		const id = this.untie(ws);
		if (id === undefined || !this.room) return;
		this.room.leave(id);
		await this.settle();
	}

	webSocketError(ws: WebSocket): Promise<void> {
		return this.webSocketClose(ws);
	}

	async alarm(): Promise<void> {
		this.wakesAt = undefined;
		const { room } = this;
		if (!room || room.isOver) {
			this.room = undefined;
			this.saved.clear();
			await this.ctx.storage.deleteAll();
			return;
		}
		room.tick();
		await this.settle();
	}

	/** settle saves what an event changed, and sets when to wake next. */
	async settle(): Promise<void> {
		const room = this.room!;
		const { storage } = this.ctx;
		if (room.settle()) storage.kv.put("room", room.kept);
		for (const id of room.touched) {
			const strokes = room.sheets.get(id);
			if (!strokes) continue;
			storage.kv.put(SHEET + id, strokes);
			this.saved.add(id);
		}
		room.touched.clear();
		for (const id of this.saved) {
			if (room.sheets.has(id)) continue;
			storage.kv.delete(SHEET + id);
			this.saved.delete(id);
		}
		const next = room.next();
		if (next === this.wakesAt) return;
		this.wakesAt = next;
		if (next === undefined) await storage.deleteAlarm();
		else await storage.setAlarm(next);
	}
}

/** open finds a name that no room has, such as "kissa42". */
async function open(env: Env): Promise<Response> {
	for (let i = 0; i < CODES; i++) {
		const code = pick(NAMES, Math.random) + String(Math.floor(Math.random() * 100)).padStart(2, "0");
		if (await env.TABLES.getByName(code).open()) return Response.json({ code });
	}
	return new Response("busy", { status: 503 });
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const { pathname, origin } = new URL(request.url);
		if (request.headers.get("Origin") !== origin) return new Response("forbidden", { status: 403 });
		if (pathname === "/api/huone" && request.method === "POST") {
			const { success } = await env.OPENS.limit({ key: request.headers.get("CF-Connecting-IP") ?? "" });
			return success ? open(env) : new Response("busy", { status: 429 });
		}
		const code = pathname.match(/^\/api\/huone\/([^/]+)$/)?.[1] ?? "";
		if (!CODE.test(code)) return new Response("missing", { status: 404 });
		if (request.headers.get("Upgrade") !== "websocket") return new Response("upgrade required", { status: 426 });
		return env.TABLES.getByName(code).fetch(request);
	},
} satisfies ExportedHandler<Env>;
