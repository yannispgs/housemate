import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end journeys (conventions § 11), in a real browser, against the app
 * built and served locally.
 *
 * ⚠️ WebKit is the REFERENCE engine, not the extra one: the main use is the
 * web app installed on an iPhone, whose engine is WebKit. A failure under
 * WebKit is a failure in production.
 *
 * Two levels: the `@critical` journeys block every PR, on both engines; all
 * journeys run after each merge (e2e-full.yml).
 */
const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  // A single worker (conventions § 11): the sign-in and entry journeys will
  // share the local database, and two journeys at once would step on each
  // other. The two engines run side by side, in separate jobs.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      // iPhone 16e: 390 × 844 points, 3× screen, touch.
      name: "webkit",
      use: {
        ...devices["iPhone 15"],
        viewport: { width: 390, height: 844 },
        browserName: "webkit",
      },
    },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `yarn build && yarn start --port ${PORT}`,
    // The journeys test the screens, not the sign-in: the latter depends on
    // Neon Auth, absent here. Switching it off is refused on Vercel
    // (src/lib/auth/mode.ts). The build id is what `/api/version` answers, so
    // that the banner's journeys can serve another one.
    env: { HOUSEMATE_AUTH: "desactivee", NEXT_PUBLIC_BUILD_ID: "e2e-build" },
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
