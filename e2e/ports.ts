// The e2e's servers: the built hello app, the fake-host harness and the risk chart's built pages. The ports are picked per run
// by playwright.config.ts and handed over through env, so two runs on one machine never collide.
export const APP_PORT = Number(process.env.POMADE_KIT_E2E_APP_PORT);
export const HARNESS_PORT = Number(process.env.POMADE_KIT_E2E_HARNESS_PORT);
export const CHART_PORT = Number(process.env.POMADE_KIT_E2E_CHART_PORT);
export const APP_ORIGIN = `http://localhost:${APP_PORT}/`;
export const HARNESS_ORIGIN = `http://localhost:${HARNESS_PORT}/`;
export const CHART_ORIGIN = `http://localhost:${CHART_PORT}/`;
