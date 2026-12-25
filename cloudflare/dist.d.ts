// What sana export and the engine's build write to dist/.

declare module "*/dist/engine.wasm" {
	const module: WebAssembly.Module;
	export default module;
}

declare module "*/dist/data.json" {
	const data: import("./engine/wasm.ts").Data;
	export default data;
}

declare module "*/dist/shell.json" {
	/** Shell is a page cut where its slots go. slots has a letter for each. */
	interface Shell {
		parts: string[];
		slots: string;
	}
	const shell: {
		account: Record<"signIn" | "code" | "ownFree" | "ownPlus", Shell>;
		days: number;
		files: string;
		missing: string;
		packs: number;
		version: string;
		word: Shell;
	};
	export default shell;
}
