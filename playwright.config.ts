import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '.env.local') });

// Extra `next dev` flags from the workflow_dispatch input; it reaches a shell
// command, so only plain flags (letters, digits, -, =, ., space) are accepted.
const nextDevArgs = process.env.E2E_NEXT_DEV_ARGS ?? '';
if (!/^[-\w=. ]*$/.test(nextDevArgs)) throw new Error(`E2E_NEXT_DEV_ARGS: only plain flags allowed, got ${JSON.stringify(nextDevArgs)}`);

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  timeout: 120000,
  testDir: './tests',
  // Database is now seeded natively during the webServer boot sequence to prevent lock conflicts
  /* v2.56.131: FILE-level, not test-level.
   *
   * CI shards the suite across runners (.github/workflows/ci.yml). With
   * `fullyParallel: true` Playwright shards by individual TEST, which can put
   * two tests from the same file — and from the same fixture — on different
   * runners with different databases. Sharding by FILE keeps a spec's tests
   * together, so a shard split can only ever separate whole files. With
   * `workers: 1` this changes nothing about how a single run executes. */
  fullyParallel: false,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: 1,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : 'html',
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: 'http://localhost:3000',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },

  /* Configure projects for major browsers */
  projects: [
    // Auth setup — runs first, saves session to .auth/admin.json
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    // Regular (non-admin) user tests — authenticated with non-admin JWT session
    {
      name: 'user',
      // mobile.spec.ts only asserts mobile-size behaviour and runs in the `mobile` project
      // (iPhone 14); at desktop size it would just repeat itself.
      testIgnore: /auth\.setup\.ts|authed\.spec\.ts|mobile\.spec\.ts/,
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        storageState: '.auth/user.json',
      },
    },
    // Authenticated tests — depend on setup, load saved session
    {
      name: 'authed',
      testMatch: /(?<![a-z])authed\.spec\.ts/,
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        storageState: '.auth/admin.json',
      },
    },
    // Truly unauthenticated tests — no session cookie at all
    {
      name: 'unauthed',
      testMatch: /unauthed\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        // No session. The home's first-visit card is marked as seen, so it can't sit
        // over what a test taps; tests/first-visit-intro.unauthed.spec.ts starts empty.
        storageState: { cookies: [], origins: [{ origin: `http://localhost:${process.env.E2E_CF_PORT || 3000}`, localStorage: [{ name: 'first-visit-intro', value: 'done' }] }] },
      },
    },
    // Mobile viewport — verify responsive layouts
    {
      name: 'mobile',
      testMatch: /mobile\.spec\.ts/,
      dependencies: ['setup'],
      use: {
        ...devices['iPhone 14'],
        storageState: '.auth/user.json',
      },
    },
  ],

  /* Run your local server before starting the tests.
   * webServer.url polls /api/ready (strict readiness probe — 200 ONLY when the
   * D1 binding can answer a query) instead of just '/' (which would 200 as soon
   * as Next.js bound the port, before miniflare's D1 was alive). Eliminates the
   * miniflare ECONNRESET race that intermittently wedged the e2e job (see
   * v2.12.1-30 CI failure analysis). */
  webServer: {
    // E2E_NEXT_DEV_ARGS: extra `next dev` flags, set only by the
    // workflow_dispatch experiment input (ci.yml); empty by default.
    command: `node scripts/setup-test-db.js && npx next dev${nextDevArgs.trim() ? ` ${nextDevArgs.trim()}` : ''}`,
    url: 'http://localhost:3000/api/ready',
    reuseExistingServer: !process.env.CI,
    // CI: 4 minutes. A cold `next dev` after a dependency-cache miss on a slow
    // runner overran 2 minutes twice (2026-10-21/22) and failed the deploy
    // before any test ran. Local stays at 2.
    timeout: process.env.CI ? 240000 : 120000,
    env: {
      // CI sizes the heap from the runner's memory (E2E_NODE_HEAP_MB, set by
      // the workflow: half of RAM, capped at 8 GB). `next dev` restarts as it
      // nears the heap limit, and those restarts are what fail tests mid-flight
      // (3 per run in the view-as leg, 2026-10-22). Locally: 4 GB as before.
      // E2E_HEAP_PROBE (CI only) adds the heap probe that feeds e2e-heap.log.
      NODE_OPTIONS: `--max-old-space-size=${process.env.E2E_NODE_HEAP_MB || 4096} --expose-gc${process.env.E2E_HEAP_PROBE ? ` --require ${path.resolve(__dirname, 'scripts/e2e-heap-probe.cjs')}` : ''}`,
      // A fixed build id so the deploy-skew guard is active here exactly as in
      // production (and identical locally and in CI, where GITHUB_SHA would
      // otherwise be picked up). tests/deploy-skew.authed.spec.ts relies on it.
      APP_BUILD_ID: 'e2e-build',
      // Email OTP specs must never hit the real Resend API (a developer's
      // .env.local may carry a real key): with no key, requestEmailOtp's dev
      // fallback records the code row without sending.
      RESEND_API_KEY: '',
      // v2.56.22: FOLLOWUPS_EPOCH suppresses follow-up slots that went 'missed'
      // before the feature launched. Seeded placements are necessarily older
      // than the real epoch, so with it in force NO slot can ever be 'missed'
      // and the expired-reminder UI becomes untestable. Pinning it to the past
      // here restores the pre-cutoff projection so the UI specs exercise real
      // slots; the cutoff itself is covered by src/domain/followups.test.ts.
      FOLLOWUPS_EPOCH: '2020-01-01T00:00:00Z'
    }
  },
});
