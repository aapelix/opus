import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
	worker: {
		name: "aaropus",
		compatibilityDate: "2026-12-01",
		entrypoint: "index.ts",
		workersDev: false,
		// What anyone may see is kept near the readers: a worker tells how long in
		// its headers, and no-store keeps the rest out.
		cache: {
			enabled: true,
		},
		observability: {
			enabled: true,
		},
		assets: {
			htmlHandling: "none",
			runWorkerFirst: [
				"/*",
				"!/a/*",
				"!/logo.png",
			],
		},
		domains: [
			"s.aapelix.dev",
		],
		env: {
			MAIL_FROM: bindings.text("kirjaudu@s.aapelix.dev"),
			MAIL_TO: bindings.text("hello@aapelix.dev"),
			STRIPE_VERSION: bindings.text("2026-08-26.dahlia"),
			STRIPE_PRICE_MONTH: bindings.text("price_1Up2SLGrWGYhAmYMH2hoaAES"),
			STRIPE_PRICE_YEAR: bindings.text("price_1Up2SLGrWGYhAmYM7dqFQAhm"),
			STRIPE_KEY: bindings.secret(),
			STRIPE_WEBHOOK_SECRET: bindings.secret(),
			EMAIL: bindings.sendEmail({
				allowedSenderAddresses: [
					"kirjaudu@s.aapelix.dev",
				],
			}),
			ENGINE: bindings.worker({
				worker: "aaropus-engine",
			}),
			LIBRARY: bindings.durableObject({
				worker: "aaropus",
				exportName: "Library",
			}),
			BUDGET: bindings.durableObject({
				worker: "aaropus",
				exportName: "Budget",
			}),
			ACCOUNTS: bindings.durableObject({
				worker: "aaropus",
				exportName: "Accounts",
			}),
			AI: bindings.ai({}),
			ASKS: bindings.rateLimit({
				namespace: "1001",
				simple: {
					limit: 10,
					period: 60,
				},
			}),
			LOGINS: bindings.rateLimit({
				namespace: "1002",
				simple: {
					limit: 6,
					period: 60,
				},
			}),
			SYNCS: bindings.rateLimit({
				namespace: "1003",
				simple: {
					limit: 30,
					period: 60,
				},
			}),
			REPORTS: bindings.rateLimit({
				namespace: "1004",
				simple: {
					limit: 3,
					period: 60,
				},
			}),
			ASSETS: bindings.assets(),
		},
		exports: {
			Library: exports.durableObject({
				storage: "sqlite",
			}),
			Budget: exports.durableObject({
				storage: "sqlite",
			}),
			Accounts: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
