/** Rikkinäinen puhelin: a sentence is drawn, the drawing is told in words, and so on. In the end all is read aloud. */

import { Game } from "./game.ts";
import { idea, pick, shuffled, type Random } from "./ideas.ts";
import { pagesOf, TEXT_MAX, type Asked, type Page, type PhoneView } from "./protocol.ts";
import { tidy, type Member, type Room } from "./room.ts";

const TIMES = {
	write: [60_000, 40_000, 25_000],
	draw: [130_000, 85_000, 50_000],
	tell: [50_000, 35_000, 20_000],
};

interface State {
	order: number[];
	/** shifts tell how far each step moves the books. */
	shifts: number[];
	step: number;
	/** books have the pages made in each, by the place of their owner in the order. */
	books: Page[][];
	done: number[];
	isRead: boolean;
	/** book and page are what is read now. */
	book: number;
	page: number;
}

/** shiftsOf lets all have a book once before anyone has it again, and not so soon that they know what the last page was made from. */
function shiftsOf(players: number, steps: number, random: Random): number[] {
	const shifts = [0];
	while (shifts.length < steps) {
		const lap = shifts.slice(shifts.length - (shifts.length % players));
		const used = [...lap, ...shifts.slice(-2)];
		shifts.push(pick([...Array(players).keys()].filter((i) => !used.includes(i)), random));
	}
	return shifts;
}

export class PhoneGame extends Game<State> {
	constructor(room: Room, s?: State) {
		super(room, s ?? { order: [], shifts: [], step: -1, books: [], done: [], isRead: false, book: 0, page: 0 });
	}

	start(): void {
		const { s, room } = this;
		const { random } = room.wires;
		s.order = shuffled(room.here.map((m) => m.id), random);
		const n = s.order.length;
		s.shifts = shiftsOf(n, pagesOf(n)[room.kept.options.rounds], random);
		s.books = s.order.map(() => []);
		this.next();
	}

	private get task(): keyof typeof TIMES {
		return this.s.step === 0 ? "write" : this.s.step % 2 ? "draw" : "tell";
	}

	/** book gives the book that a member has now, if any. */
	private book(id: number): Page[] | undefined {
		const { order, shifts, step, books } = this.s;
		const at = order.indexOf(id);
		return at < 0 ? undefined : books[(at + shifts[step]) % order.length];
	}

	private next(): void {
		const { s, room } = this;
		if (++s.step >= s.shifts.length) {
			s.isRead = true;
			room.rest();
			return room.show();
		}
		s.done = [];
		for (const id of s.order) {
			const page: Page = { by: id, laughs: [] };
			if (this.task === "draw") page.sheet = room.newSheet();
			else page.text = "";
			this.book(id)!.push(page);
		}
		room.wait(TIMES[this.task][room.kept.options.pace]);
		room.show();
	}

	due(): void {
		if (this.s.isRead) return;
		// The next one needs something to go on.
		for (const book of this.s.books) if (book.at(-1)!.text === "") book.at(-1)!.text = idea(this.room.wires.random);
		this.next();
	}

	changed(): void {
		this.check();
	}

	private check(): void {
		const { s, room } = this;
		if (s.isRead || room.kept.stage !== "game") return;
		const making = room.here.filter((m) => s.order.includes(m.id));
		if (making.length && making.every((m) => s.done.includes(m.id))) this.due();
	}

	hear(m: Member, asked: Asked): void {
		const { s, room } = this;
		if (s.isRead) {
			if (asked.t === "next" && m.id === room.kept.host) this.turn();
			else if (asked.t === "laugh") this.laugh(m);
			return;
		}
		if (asked.t === "next" && m.id === room.kept.host) {
			// This page is the last one.
			s.shifts.length = s.step + 1;
			return room.show();
		}
		const page = this.book(m.id)?.at(-1);
		if (!page) return;
		if (asked.t === "text" && page.text !== undefined && !s.done.includes(m.id)) {
			page.text = tidy(asked.text, TEXT_MAX);
		} else if (asked.t === "done") {
			s.done = s.done.filter((id) => id !== m.id);
			if (asked.isDone && page.text !== "") s.done.push(m.id);
			room.show();
			this.check();
		}
	}

	private laugh(m: Member): void {
		const { s, room } = this;
		const page = s.books[s.book][s.page];
		room.all({ t: "laugh", id: m.id });
		if (page.by === m.id || page.laughs.includes(m.id)) return;
		page.laughs.push(m.id);
		const by = room.member(page.by);
		if (by) by.score++;
		room.show();
	}

	private turn(): void {
		const { s, room } = this;
		if (++s.page >= s.books[s.book].length) {
			s.page = 0;
			if (++s.book >= s.books.length) {
				s.book--;
				return room.end();
			}
		}
		room.show();
	}

	draws(id: number, sheet: string): boolean {
		return !this.s.isRead && !this.s.done.includes(id) && this.book(id)?.at(-1)?.sheet === sheet;
	}

	sees(id: number, sheet: string): boolean {
		const { s } = this;
		const seen = s.isRead ? s.books[s.book].slice(0, s.page + 1) : (this.book(id)?.slice(-2) ?? []);
		return seen.some((page) => page.sheet === sheet);
	}

	view(m: Member): PhoneView {
		const { s } = this;
		const common = { mode: "phone" as const, steps: s.shifts.length, done: s.done, book: s.book, books: s.books.length };
		if (s.isRead) return { ...common, step: s.step, task: "album", owner: s.order[s.book], pages: s.books[s.book].slice(0, s.page + 1) };
		const book = this.book(m.id);
		if (!book) return { ...common, step: s.step, task: "wait", pages: [] };
		const { text, sheet } = book.at(-1)!;
		return { ...common, step: s.step, task: this.task, from: book.at(-2), text, sheet, pages: [] };
	}
}
