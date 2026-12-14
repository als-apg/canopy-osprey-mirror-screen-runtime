// Browser tests for the built viewer, served under a path prefix by
// e2e/server.mjs (a mirror of canopy_mcp's static routes). Run after
// `pnpm build`: the server serves dist/ as-is and never builds.
//
// Specs are named *.e2e.ts so vitest's default include (*.test.* / *.spec.*)
// never collects them.

import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

// Each checkout gets its own port, so runs from two checkouts on one host
// never share a server. E2E_PORT overrides it.
const checkout = dirname(fileURLToPath(import.meta.url));
const derivedPort = 20_000 + (createHash('sha256').update(checkout).digest().readUInt16BE(0) % 10_000);
const port = Number(process.env.E2E_PORT ?? derivedPort);
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.e2e\.ts$/,
  // Traces and failure context; ignored by e2e/.gitignore.
  outputDir: './e2e/.results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'line' : 'list',
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // The host-stylesheet mechanics and contract specs also run on Gecko.
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testMatch: /host-(mechanics|contract)\.e2e\.ts$/,
    },
  ],
  webServer: {
    command: 'node e2e/server.mjs',
    url: `${origin}/x/y/health`,
    env: { E2E_PORT: String(port), E2E_PREFIX: '/x/y' },
    // A server already on the port may serve another checkout's build, so a
    // run starts its own and fails if the port is taken. E2E_REUSE=1 reuses a
    // server you started yourself (node e2e/server.mjs with the same E2E_PORT).
    reuseExistingServer: process.env.E2E_REUSE === '1',
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
