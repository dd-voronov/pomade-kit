// The e2e's two servers: the built hello app and the fake-host harness. The ports are picked per run
// by playwright.config.ts and handed over through env, so two runs on one machine never collide.
export const APP_PORT = Number(process.env.POMADE_KIT_E2E_APP_PORT);
export const HARNESS_PORT = Number(process.env.POMADE_KIT_E2E_HARNESS_PORT);
export const APP_ORIGIN = `http://localhost:${APP_PORT}/`;
export const HARNESS_ORIGIN = `http://localhost:${HARNESS_PORT}/`;
