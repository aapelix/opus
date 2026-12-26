import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
	worker: {
		name: "aaropus-engine",
		compatibilityDate: "2026-12-01",
		entrypoint: "index.ts",
		workersDev: false,
		previewUrls: false,
		limits: {
			cpuMs: 10000,
		},
		observability: {
			enabled: true,
		},
		assets: {
			htmlHandling: "none",
			runWorkerFirst: true,
		},
		env: {
			ENGINE: bindings.durableObject({
				worker: "aaropus-engine",
				exportName: "Engine",
			}),
			ASSETS: bindings.assets(),
		},
		exports: {
			Engine: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
