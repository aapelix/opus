/** The wardrobe: a player's own otter, and all it can wear. */

import { useEffect, useRef, useState } from "preact/hooks";
import { LOOKS, type Look } from "../src/protocol.ts";
import { burst, middle } from "./fx.ts";
import { Otter, Thing } from "./otter.tsx";
import { Choices, Icon } from "./parts.tsx";
import { sound } from "./sound.ts";

type Part = keyof Look;

const PARTS: Part[] = ["hat", "face", "fur", "thing"];
const TITLES = ["Hattu", "Ilme", "Turkki", "Tassut"];
const NAMES: Record<Part, string[]> = {
	hat: ["Silinteri", "Tonttulakki", "Kruunu", "Lippis", "Juhlahattu", "Viikinkikypärä", "Kärpässieni", "Kokin hattu", "Kukka korvalla", "Propellihattu", "Ankka", "Ei hattua"],
	face: ["Hymy", "Nauru", "Kiukku", "Haukotus", "Aurinkolasit", "Hassuttelu", "Silmänisku", "Rakastunut", "Itku", "Herrasmies", "Virne", "Merirosvo"],
	fur: ["Ruskea", "Harmaa", "Pinkki", "Vihreä", "Kulta", "Violetti", "Valkoinen", "Musta", "Turkoosi", "Lehmä", "Tiikeri", "Sateenkaari"],
	thing: ["Tyhjät tassut", "Kala", "Sydän", "Päivänkakkara", "Kaakao", "Jäätelö", "Ilmapallo", "Kynä", "Taikasauva", "Pizza", "Lahja", "Simpukka"],
};

const NO_HAT = 11;
const LAUGH = 1;
const TICKLED = 650;
/** DIZZY is how many pokes make the otter do a somersault. */
const DIZZY = 7;
const ROLLS = 10;
/** GAZE is how far the eyes move, in the units of the drawing. */
const GAZE = 2.4;

const any = () => Math.floor(Math.random() * LOOKS);
export const anyLook = (): Look => ({ fur: any(), hat: any(), face: any(), thing: any() });

/** Shown is what the mirror shows: a look, the part that changed last, and the look before it. */
interface Shown {
	look: Look;
	n: number;
	by?: Part | "roll";
	was?: Look;
}

/** Sample shows what a tile of the tray gives, as large as fits. */
function Sample({ part, look }: { part: Part; look: Look }) {
	if (part === "thing") return <Thing thing={look.thing} />;
	if (part === "hat") return <Otter look={look} box="bust" />;
	return <Otter look={{ ...look, hat: NO_HAT, thing: 0 }} box={part === "fur" ? "coat" : "face"} />;
}

export function Dresser({ look, onChange }: { look: Look; onChange: (look: Look) => void }) {
	const [open, show] = useState(0);
	const [shown, set] = useState<Shown>({ look, n: 0 });
	const [pokes, poked] = useState(0);
	const [isTickled, tickle] = useState(false);
	const [isRolling, roll] = useState(false);
	const mirror = useRef<HTMLButtonElement>(null);
	const timers = useRef<ReturnType<typeof setTimeout>[]>([]).current;
	const part = PARTS[open];

	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			const box = mirror.current!.getBoundingClientRect();
			const [x, y] = [e.clientX - box.x - box.width / 2, e.clientY - box.y - box.height / 2];
			const far = Math.max(60, Math.hypot(x, y));
			mirror.current!.style.setProperty("--gaze", `${(GAZE * x) / far}px ${(GAZE * y) / far}px`);
		};
		addEventListener("pointermove", onMove, { passive: true });
		return () => {
			removeEventListener("pointermove", onMove);
			timers.forEach(clearTimeout);
		};
	}, []);

	const wear = (next: Look, by: Shown["by"]) => set((old) => ({ look: next, n: old.n + 1, by, was: old.look }));

	const pick = (n: number) => {
		if (isRolling || n === shown.look[part]) return;
		const next = { ...shown.look, [part]: n };
		wear(next, part);
		sound.wear(part);
		onChange(next);
	};

	/** draw goes through many looks, ever slower, and stays at the last. */
	const draw = () => {
		if (isRolling) return;
		roll(true);
		let at = 0;
		for (let i = 0; i <= ROLLS; i++) {
			timers.push(setTimeout(() => {
				const next = anyLook();
				wear(next, "roll");
				sound.roll(i);
				if (i < ROLLS) return;
				roll(false);
				sound.good();
				burst(...middle(".mirror"), 30);
				onChange(next);
			}, at));
			at += 40 + 2.2 * i * i;
		}
	};

	const poke = () => {
		sound.giggle(pokes % DIZZY);
		poked(pokes + 1);
		tickle(true);
		if (pokes % DIZZY === DIZZY - 1) burst(...middle(".mirror"), 34);
		timers.push(setTimeout(() => tickle(false), TICKLED));
	};

	const { look: now, was, by, n } = shown;
	const flip = pokes && pokes % DIZZY === 0 ? "dizzy" : "tickled";
	return (
		<div class="dresser">
			<div class="glass">
				<button type="button" ref={mirror} class="mirror" aria-label="Kutita saukkoa" onClick={poke}>
					{by === "fur" && was && <span class="was" key={`was${n}`}><Otter look={was} /></span>}
					<span key={n} class={`spring by-${by}`}><span key={pokes} class={pokes ? flip : ""}><Otter look={isTickled ? { ...now, face: LAUGH } : now} /></span></span>
				</button>
				<button type="button" class={`dice ${isRolling ? "rolling" : ""}`} aria-label="Arvo saukko" title="Arvo saukko" onClick={draw}><Icon name="dice" /></button>
			</div>
			<Choices names={TITLES} value={open} label="Mitä vaihdetaan" onPick={show} />
			<div class="tray" key={part} role="group" aria-label={TITLES[open]}>
				{NAMES[part].map((name, i) => (
					<button type="button" class="tile" style={{ "--i": i }} aria-label={name} title={name} aria-pressed={now[part] === i} onClick={() => pick(i)}>
						<Sample part={part} look={{ ...now, [part]: i }} />
					</button>
				))}
			</div>
		</div>
	);
}
