import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
	worker: {
		name: "p95-bench-feedback",
		compatibilityDate: "2026-12-26",
		entrypoint: "index.mjs",
		workersDev: false,
		previewUrls: false,
		observability: {
			enabled: false,
		},
		triggers: [
			triggers.fetch({
				pattern: "p95.qainsights.com/api/feedback",
				zone: "qainsights.com",
			}),
			triggers.fetch({
				pattern: "p95.qainsights.com/stats*",
				zone: "qainsights.com",
			}),
		],
		env: {
			OWNER_TOKEN: bindings.secret(),
			DB: bindings.d1({
				name: "p95-bench-feedback",
				id: "cc98ea1f-e1d9-47be-bc12-0c8220098e81",
			}),
			VOTE_LIMIT: bindings.rateLimit({
				namespace: "950711",
				simple: {
					limit: 30,
					period: 60,
				},
			}),
		},
	},
});
