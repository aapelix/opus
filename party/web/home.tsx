/** The first screen: who you are, and which room to go to. */

import type { VNode } from "preact";
import { useRef, useState } from "preact/hooks";
import { NAME_MAX } from "../src/protocol.ts";
import { Dresser } from "./dress.tsx";
import type { Own } from "./net.ts";
import { Button, Word } from "./parts.tsx";
import { sound } from "./sound.ts";

interface Needs {
	own: Own;
	code?: string;
	/** isBusy is true while a room is being made or joined. */
	isBusy: boolean;
	problem?: string;
	onOwn: (own: Own) => void;
	onOpen: () => void;
	onJoin: (code: string) => void;
	volume: VNode;
}

export function Home({ own, code, isBusy, problem, onOwn, onOpen, onJoin, volume }: Needs) {
	const [typed, type] = useState("");
	const field = useRef<HTMLInputElement>(null);
	return (
		<main class="home">
			{volume}
			<h1>
				<Word text="aaropus" from={0} />
				<Word text="kekkerit" class="second" from={7} />
			</h1>
			<section class="card entry">
				<Dresser look={own.look} onChange={(look) => onOwn({ ...own, look })} />
				<input class="field name" value={own.name} maxLength={NAME_MAX} placeholder="Nimesi" aria-label="Nimesi" autocomplete="nickname" spellcheck={false} onInput={(e) => (sound.key(), onOwn({ ...own, name: e.currentTarget.value }))} />
				{problem && <p class="problem" role="alert">{problem}</p>}
				{code ? (
					<>
						<Button class="big yes" isOff={isBusy} onClick={() => onJoin(code)}>Liity: {code}</Button>
						<Button class="plain" isOff={isBusy} onClick={onOpen}>Tee oma huone</Button>
					</>
				) : (
					<>
						<Button class="big yes" isOff={isBusy} onClick={onOpen}>Uusi huone</Button>
						<form class="join" onSubmit={(e) => (e.preventDefault(), typed.trim() ? onJoin(typed.trim().toLowerCase()) : field.current?.focus())}>
							<input ref={field} class="field" value={typed} placeholder="Koodi, esim. kissa42" aria-label="Huoneen koodi" autocomplete="off" autocapitalize="off" spellcheck={false} maxLength={8} onInput={(e) => type(e.currentTarget.value)} />
							<Button type="submit" isOff={isBusy}>Liity</Button>
						</form>
					</>
				)}
			</section>
			<p class="foot"><a href="https://s.aapelix.dev">aaropus-sanakirja</a> · <a href="https://s.aapelix.dev/tietosuoja">Tietosuoja</a></p>
		</main>
	);
}
