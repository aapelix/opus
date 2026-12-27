/** The otters, drawn after the one in the logo. */

import type { VNode } from "preact";
import type { Look } from "../src/protocol.ts";
import { INK } from "./fx.ts";

/** COATS have the fur, its shade and the belly. */
const COATS = [
	["#ba7545", "#8f5136", "#f3d19b"],
	["#7f93ad", "#5d6f8c", "#dfe7ee"],
	["#f08fb4", "#cf6a94", "#ffe0e6"],
	["#8cc152", "#68993a", "#eaf5c4"],
	["#f2b632", "#cf8f1d", "#fff0b8"],
	["#9a78d6", "#7657b0", "#e6d9fa"],
	["#f4efe6", "#d3c8ba", "#ffffff"],
	["#54475c", "#3a2f42", "#c9b9c9"],
	["#56c7b6", "#33968a", "#dcf7ee"],
	["#fbf7f0", "#d3c8ba", "#ffd9dd"],
	["#f39a4a", "#c96f2b", "#fff0d6"],
	["url(#rainbow)", "#7657b0", "#fffdf7"],
];

const BODY = "M30 52C30 34 42 27 60 27S90 34 90 52L91 84C101 108 98 142 82 143H38C22 142 19 108 29 84Z";

const HATS: VNode[] = [
	<g>
		<path d="M41 25V-18Q60-24 79-18V25Z" fill="#3a3140" />
		<path d="M41 12Q60 18 79 12V25H41Z" fill="#ea6262" />
		<ellipse cx="60" cy="27" rx="33" ry="7" fill="#3a3140" />
	</g>,
	<g>
		<circle cx="60" cy="-6" r="8" fill="#fff" />
		<path d="M32 32Q32 2 60 2T88 32Z" fill="#ea6262" />
		<rect x="28" y="22" width="64" height="13" rx="6" fill="#fff" />
	</g>,
	<g>
		<path d="M36 32 32 0 47 13 60-6 73 13 88 0 84 32Q60 38 36 32Z" fill="#ffd93b" />
		<circle cx="60" cy="22" r="4.5" fill="#ea6262" />
	</g>,
	<g>
		<path d="M33 32Q32 4 60 4T87 32Z" fill="#5ba6f0" />
		<path d="M58 24Q98 18 108 32 88 36 58 34Z" fill="#3b6fc4" />
		<circle cx="60" cy="3" r="3.5" fill="#3b6fc4" />
	</g>,
	<g>
		<path d="M38 31 60-24 82 31Q60 38 38 31Z" fill="#bf7adf" />
		<path d="M49 4 74 11M43 18 79 24" stroke="#ffd93b" />
		<circle cx="60" cy="-25" r="7" fill="#ffd93b" />
	</g>,
	<g>
		<path d="M38 22Q16 22 14-8 28 6 42 8ZM82 22Q104 22 106-8 92 6 78 8Z" fill="#fff3d6" />
		<path d="M34 32Q32 2 60 2T86 32Z" fill="#a9b4c2" />
		<path d="M31 24H89V34H31Z" fill="#7d8b9e" />
	</g>,
	<g>
		<path d="M20 28Q20-14 60-14T100 28Q60 40 20 28Z" fill="#ea6262" />
		<g fill="#fff" stroke="none"><circle cx="60" cy="1" r="8" /><circle cx="37" cy="13" r="6" /><circle cx="83" cy="13" r="6" /><circle cx="60" cy="23" r="4" /></g>
	</g>,
	<g>
		<path d="M38 14Q20 10 26-6 36-16 45-10 58-26 74-11 88-16 94-5 98 10 82 14Z" fill="#fff" />
		<path d="M38 10H82V32Q60 37 38 32Z" fill="#fff" />
	</g>,
	<g transform="translate(86 26)">
		<g fill="#ffb3d1">{[0, 72, 144, 216, 288].map((turn) => <circle cx="0" cy="-10" r="7.5" transform={`rotate(${turn})`} />)}</g>
		<circle r="6" fill="#ffd93b" />
	</g>,
	<g>
		<path d="M33 32Q32 4 60 4T87 32Z" fill="#ffd93b" />
		<path d="M46 31Q46 6 60 4 74 6 74 31Z" fill="#ea6262" />
		<path d="M29 32Q60 24 91 32" />
		<path d="M60 4V-8" />
		<path class="rotor" d="M60-9Q46-20 36-11 46-2 60-9 74-20 84-11 74-2 60-9Z" fill="#5ba6f0" stroke-width="4" />
	</g>,
	<g>
		<path d="M36 13Q42 34 62 33T88 6Q78 11 71 7 73-4 66-11 55-20 45-11 39-4 44 5 42 10 36 13Z" fill="#ffd93b" />
		<path d="M44-7 31-3Q35 4 45 1Z" fill="#ff9c40" stroke-width="4" /><circle cx="54" cy="-6" r="3" fill={INK} stroke="none" /><path d="M59 16Q68 24 77 14" stroke-width="4" />
	</g>,
	<g />,
];

const dot = (x: number, r = 4) => <circle class="eye" cx={x} cy="50" r={r} fill={INK} stroke="none" />;
const SMILE = <path d="M55 68Q60 72 65 68" />;

const FACES: VNode[] = [
	<g>{dot(45)}{dot(75)}{SMILE}</g>,
	<g><path d="M40 52Q45 44 50 52M70 52Q75 44 80 52" /><path d="M53 67H67Q66 77 60 77T53 67Z" fill="#cc3048" /></g>,
	<g>{dot(45)}{dot(75)}<path d="M38 41 51 46M82 41 69 46M55 71Q60 66 65 71" /></g>,
	<g><path d="M40 50H50M70 50H80" /><circle cx="60" cy="71" r="3" fill={INK} /></g>,
	<g><path d="M35 44H57V50Q55 58 46 58T35 50ZM63 44H85V50Q83 58 74 58T63 50Z" fill={INK} /><path d="M56 46H64" /><path d="M41 49 45 47M69 49 73 47" stroke="#fff" stroke-width="2.5" />{SMILE}</g>,
	<g><g fill="#fff"><circle cx="45" cy="49" r="8" /><circle cx="75" cy="49" r="8" /></g>{dot(47, 3)}{dot(72, 3)}<path d="M54 68H66M58 69V73Q58 77 61.5 77T65 73V69" fill="#f27fc0" /></g>,
	<g>{dot(45)}<path d="M69 51Q75 45 81 51" /><path d="M53 68Q62 74 68 66" /></g>,
	<g><g class="beat" fill="#ea6262" stroke-width="3">{[45, 75].map((x) => <path d="M0 9C-14 0-12-10-5-10-2-10 0-8 0-6 0-8 2-10 5-10 12-10 14 0 0 9Z" transform={`translate(${x} 49) scale(0.85)`} />)}</g><path d="M53 67H67Q66 77 60 77T53 67Z" fill="#cc3048" /></g>,
	<g>{dot(45)}{dot(75)}<path d="M39 42 49 39M81 42 71 39M55 73Q60 67 65 73" /><path class="tear" d="M81 54Q87 62 81 66 75 62 81 54Z" fill="#8ec5f7" stroke-width="3" /></g>,
	<g>{dot(45)}{dot(75)}<circle cx="75" cy="50" r="10" fill="rgb(255 255 255 / 0.35)" stroke="#d99a1c" /><path d="M85 53Q90 66 86 78" stroke="#d99a1c" stroke-width="2.5" /><path d="M60 67Q52 62 46 69 41 74 37 70 40 80 50 77 57 75 60 71 63 75 70 77 80 80 83 70 79 74 74 69 68 62 60 67Z" fill={INK} stroke="none" /></g>,
	<g><path d="M40 49Q45 43 50 49M70 49Q75 43 80 49" /><path d="M46 67H74Q73 79 60 79T46 67Z" fill="#fff" /><path d="M53 68V77M60 68V78M67 68V77" stroke-width="2.5" /></g>,
	<g>{dot(45)}<path d="M31 41 89 47" stroke-width="3" /><path d="M66 44H85V50Q84 59 75 59T66 50Z" fill={INK} /><path d="M54 69Q61 74 67 67" /></g>,
];

/** THINGS are what an otter has in its paws. */
const THINGS: (VNode | null)[] = [
	null,
	<g transform="translate(-2 -8)">
		<path d="M38 100Q48 86 64 90 74 93 78 100L89 91Q86 101 89 111L78 103Q72 112 62 112 47 113 38 100Z" fill="#5ba6f0" />
		<path d="M53 91Q58 100 53 110" stroke-width="3" /><circle cx="46" cy="98" r="2.5" fill={INK} stroke="none" />
	</g>,
	<path d="M60 121C34 104 38 84 50 84 56 84 60 88 60 92 60 88 64 84 70 84 82 84 86 104 60 121Z" fill="#ea6262" />,
	<g>
		<path d="M60 94V132M60 126Q68 116 74 120 72 128 60 128" stroke="#4f8a2c" />
		<g fill="#fff">{[0, 60, 120, 180, 240, 300].map((turn) => <ellipse cx="60" cy="81" rx="5.5" ry="8" transform={`rotate(${turn} 60 90)`} stroke-width="3.5" />)}</g>
		<circle cx="60" cy="90" r="6" fill="#ffd93b" stroke-width="3.5" />
	</g>,
	<g>
		<path d="M75 95Q87 94 86 103T74 112" /><path d="M44 88H76V112Q75 121 66 121H54Q45 121 44 112Z" fill="#fffdf7" /><path d="M48 92H72" stroke="#6e3f45" />
		<path class="steam" d="M53 81Q50 77 53 73M66 81Q63 77 66 73" stroke="#fff" stroke-width="3.5" />
	</g>,
	<g>
		<path d="M48 97 60 130 72 97Z" fill="#e0a55a" /><path d="M54 103 65 116M66 103 56 116" stroke-width="2.5" />
		<path d="M45 97Q43 78 60 78T75 97Q68 102 64 97 60 103 55 98 49 102 45 97Z" fill="#ff9fc6" /><circle cx="60" cy="76" r="4" fill="#ea6262" stroke-width="3.5" />
	</g>,
	<g>
		<path d="M61 112Q72 92 98 74 108 64 109 40" stroke-width="3" />
		<path d="M109 -4C126-4 130 24 109 39 88 24 92-4 109-4Z" fill="#ea6262" /><path d="M105 44H113L109 38Z" fill="#ea6262" stroke-width="4" /><path d="M100 10Q102 4 106 3" stroke="#fff" stroke-width="3.5" />
	</g>,
	<g transform="rotate(38 60 104)">
		<path d="M53 78H67V122L60 136 53 122Z" fill="#ffd93b" /><path d="M53 122H67L60 136Z" fill="#fff3d6" /><path d="M53 78V73Q53 69 60 69T67 73V78Z" fill="#ff9fc6" />
	</g>,
	<g>
		<path d="M54 126 72 86" stroke-width="9" /><path d="M54 126 72 86" stroke="#fffdf7" stroke-width="3.5" />
		<path class="twinkle" d="M75 62 80 73 92 74 83 82 86 94 75 88 65 94 67 82 58 74 70 73Z" fill="#ffd93b" />
	</g>,
	<g transform="translate(0 -4)">
		<path d="M42 86Q60 78 79 86L61 126Z" fill="#ffd93b" /><path d="M40 85Q60 76 81 85 82 92 77 91 60 83 44 91 39 92 40 85Z" fill="#c9803f" />
		<g fill="#ea6262" stroke-width="3"><circle cx="54" cy="96" r="4" /><circle cx="66" cy="99" r="4" /></g>
	</g>,
	<g>
		<path d="M43 96H77V122H43Z" fill="#bf7adf" /><path d="M40 88H80V98H40Z" fill="#d6a4ee" /><path d="M60 88V122" stroke="#ffd93b" stroke-width="6" />
		<path d="M60 87Q46 84 49 77T60 87Q74 84 71 77T60 87Z" fill="#ffd93b" stroke-width="4" />
	</g>,
	<g transform="translate(0 -5)">
		<path d="M60 120 41 101Q39 84 60 82T79 101Z" fill="#ffae84" /><path d="M60 118V90M58 117 49 95M62 117 71 95" stroke-width="3" /><path d="M52 118H68L66 125H54Z" fill="#ffae84" />
	</g>,
];

/** MARKS are drawn on some coats. */
const MARKS: Record<number, VNode> = {
	9: <g fill="#3a3140"><path d="M31 36Q46 26 48 40 44 52 31 48ZM90 84Q78 90 80 101 88 108 96 104ZM27 118Q36 114 39 124 38 136 30 134Z" /></g>,
	10: <path d="M60 28V38M50 29 52 37M70 29 68 37M31 88 37 91M89 88 83 91M25 122 35 122M95 122 85 122M27 131 36 129M93 131 84 129" stroke="#4a2b26" stroke-width="5" />,
};

const RAINBOW = ["#ea6262", "#ffae5c", "#ffd93b", "#8cc152", "#5ba6f0", "#9a78d6"];

/** BOXES are how much of an otter shows. */
const BOXES = { whole: "0 -36 124 186", bust: "10 -36 100 122", face: "27 26 66 62", coat: "14 20 96 98" };

/** Otter is a whole otter, or a part of one. */
export function Otter({ look: { fur, hat, face, thing }, box = "whole" }: { look: Look; box?: keyof typeof BOXES }) {
	const [coat, shade, belly] = COATS[fur];
	return (
		<svg class={box === "whole" ? "otter" : "otter bust"} viewBox={BOXES[box]} aria-hidden={true} fill="none" stroke={INK} stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
			{fur === COATS.length - 1 && <defs><linearGradient id="rainbow" gradientUnits="userSpaceOnUse" x1="0" y1="26" x2="0" y2="143">{RAINBOW.map((c, i) => <stop offset={i / (RAINBOW.length - 1)} stop-color={c} />)}</linearGradient></defs>}
			<path d="M84 118Q104 122 119 135 116 146 78 143Z" fill={shade} />
			<circle cx="32" cy="35" r="8" fill={coat} />
			<circle cx="88" cy="35" r="8" fill={coat} />
			<path d={BODY} fill={coat} />
			<g stroke="none">
				{MARKS[fur]}
				<path d="M44 143C38 122 42 92 48 80H72C78 92 82 122 76 143Z" fill={belly} />
				<ellipse cx="60" cy="65" rx="17" ry="14" fill={belly} />
				<path d="M32 78Q42 86 47 80L46 74Q38 78 31 72ZM88 78Q78 86 73 80L74 74Q82 78 89 72Z" fill={shade} />
			</g>
			<path d={BODY} />
			{(box === "whole" || box === "coat") && (
				<>
					<g class="thing">{THINGS[thing]}</g>
					{/* The paws point to the middle of the belly, as in the logo. */}
					<g fill={coat}>
						<path d="M37 87C34 97 39 101 50 100 55 101 55 106 52 109 46 118 33 119 25 110" />
						<path d="M83 87C86 97 81 102 69 103 64 104 64 109 67 112 74 120 87 120 95 110" />
					</g>
					<path d="M29 109Q38 114 47 110 40 116 31 113ZM91 109Q82 115 72 113 80 118 89 114Z" fill={shade} stroke="none" />
					<path d="M36 143Q38 134 47 135T54 143ZM66 143Q68 134 75 135T84 143Z" fill={coat} />
				</>
			)}
			<path d="M36 62 16 59M36 69 18 73M84 62 104 59M84 69 102 73" stroke-width="4" />
			<path d="M52 56Q60 51 68 56 67 64 60 64T52 56Z" fill="#6e3f45" stroke-width="4" />
			<g class="face" stroke-width="4">{FACES[face]}</g>
			<g class="hat">{HATS[hat]}</g>
		</svg>
	);
}

/** Thing is what an otter may hold, on its own. */
export const Thing = ({ thing }: { thing: number }) => (
	<svg class="otter bust" viewBox={thing === 6 ? "78 -10 60 60" : "28 68 64 66"} aria-hidden={true} fill="none" stroke={INK} stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
		{THINGS[thing] ?? <path d="M46 88 74 116M74 88 46 116" stroke="rgb(31 16 42 / 0.35)" stroke-width="6" />}
	</svg>
);
