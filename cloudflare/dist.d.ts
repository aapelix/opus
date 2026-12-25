// What sana export writes to dist/.

declare module "*/dist/data.json" {
	const data: import("../engine/src/app.ts").Manifest;
	export default data;
}

declare module "*/dist/shell.json" {
	const shell: import("../sana/src/shell.ts").Shells;
	export default shell;
}
