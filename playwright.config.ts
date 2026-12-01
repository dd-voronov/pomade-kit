import { defineConfig, devices } from "@playwright/test";

import { createServer } from "node:net";

// Two free ports per run, picked once in the main process; workers inherit them through env.
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

if (!process.env.POMADE_KIT_E2E_APP_PORT) {
  const app = await freePort();
  let harness = await freePort();
  while (harness === app) harness = await freePort();
  process.env.POMADE_KIT_E2E_APP_PORT = String(app);
  process.env.POMADE_KIT_E2E_HARNESS_PORT = String(harness);
}
const APP_PORT = Number(process.env.POMADE_KIT_E2E_APP_PORT);
const HARNESS_PORT = Number(process.env.POMADE_KIT_E2E_HARNESS_PORT);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: "list",
  use: { ...devices["Desktop Chrome"] },
  webServer: [
    {
      command: `npm run hello:build && npx vite preview --config examples/hello/vite.config.ts --port ${APP_PORT} --strictPort`,
      url: `http://localhost:${APP_PORT}/manifest.json`,
      reuseExistingServer: false,
    },
    {
      command: `npx vite --config e2e/vite.config.ts --port ${HARNESS_PORT} --strictPort`,
      url: `http://localhost:${HARNESS_PORT}/harness.html`,
      reuseExistingServer: false,
    },
  ],
});
