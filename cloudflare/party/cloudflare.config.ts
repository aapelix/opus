import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
	worker: {
		name: "aaropus-party",
		compatibilityDate: "2026-12-01",
		entrypoint: "index.ts",
		workersDev: false,
		observability: {
			enabled: true,
		},
		// The page is the same for every room, so only the rooms need the worker.
		assets: {
			htmlHandling: "none",
			notFoundHandling: "single-page-application",
			runWorkerFirst: [
				"/api/*",
			],
		},
		domains: [
			"p.aapelix.dev",
		],
		env: {
			TABLES: bindings.durableObject({
				worker: "aaropus-party",
				exportName: "Table",
			}),
			OPENS: bindings.rateLimit({
				namespace: "1005",
				simple: {
					limit: 10,
					period: 60,
				},
			}),
		},
		exports: {
			Table: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
