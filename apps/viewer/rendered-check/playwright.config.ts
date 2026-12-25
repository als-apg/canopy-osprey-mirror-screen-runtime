// The rendered check's own Playwright config (run.mjs passes it with -c).
// It shares nothing with the browser suite's config: another port, its own
// spec (check.rc.ts, which the suite's *.e2e.ts match and vitest's
// *.test.* / *.spec.* never collect), and output outside the repo tree
// ($RC_OUT). So a check can run beside a suite run on the same checkout.

import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const viewer = resolve(here, '..');
const out = process.env.RC_OUT;
if (!out) throw new Error('RC_OUT is not set: run the check through rendered-check/run.mjs');
const dist = process.env.VIEWER_DIST;
/** The drafts folder served (run.mjs --drafts); the server's default when unset. */
const drafts = process.env.RC_DRAFTS;
if (!dist) throw new Error('VIEWER_DIST is not set: run the check through rendered-check/run.mjs');

// The suite derives 20000..29999 from the checkout; the check takes 30000..39999.
const derivedPort =
  30_000 + (createHash('sha256').update(viewer).digest().readUInt16BE(0) % 10_000);
const port = Number(process.env.RC_PORT ?? derivedPort);
const origin = `http://127.0.0.1:${port}`;

const RASTER_ARGS =
  '--disable-gpu --disable-gpu-rasterization --num-raster-threads=1 --disable-checker-imaging --disable-partial-raster';

export default defineConfig({
  testDir: here,
  testMatch: /check\.rc\.ts$/,
  outputDir: join(out, '.playwright'),
  fullyParallel: true,
  workers: Number(process.env.RC_WORKERS ?? 3),
  retries: 0,
  reporter: [['list'], ['json', { outputFile: join(out, '.playwright', 'report.json') }]],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,
    viewport: { width: 1400, height: 1150 },
    timezoneId: 'UTC',
    locale: 'en-US',
    trace: 'off',
    // Raster as one deterministic pass: software raster on one thread, images drawn at
    // full quality at once (no low-quality first pass), no partial tile updates.
    launchOptions: {
      args: (process.env.RC_RASTER_ARGS ?? RASTER_ARGS).split(' ').filter(Boolean),
    },
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: 'node e2e/server.mjs',
    cwd: viewer,
    url: `${origin}/x/y/health`,
    env: {
      E2E_PORT: String(port),
      E2E_PREFIX: '/x/y',
      VIEWER_DIST: dist,
      ...(drafts ? { E2E_DRAFTS: drafts } : {}),
    },
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
