// What sana export writes to dist/.

declare module "*/dist/data.json" {
	const data: import("../engine/src/app.ts").Manifest;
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
