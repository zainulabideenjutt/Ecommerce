import 'dotenv/config';
import { defineConfig, devices } from '@playwright/test';

const PORT = 3000;
const baseURL = `http://localhost:${PORT}`;

/**
 * See https://playwright.dev/docs/test-configuration.
 * Uses the installed Google Chrome (channel: 'chrome'), so no browser download is needed.
 * Every flow runs at the three sizes the project must support: 375, 768 and 1280 px.
 */
// Specs that change store-wide settings run last (see projects below): settings, payment settings, online payment.
const SETTINGS_SPEC = /(settings|online-payment)\.spec\.ts/;
// NFR-2: cross-browser.spec.ts runs one purchase on each engine, only with `npm run test:e2e:browsers`
// (needs `npx playwright install firefox webkit`; WEBKIT_PATH points at another WebKit if needed).
const CROSS_BROWSER_SPEC = /cross-browser\.spec\.ts/;
const browsers = [
  { name: 'iphone-safari', use: { ...devices['iPhone 15'], launchOptions: { executablePath: process.env.WEBKIT_PATH } } },
  { name: 'android-chrome', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  { name: 'desktop-firefox', use: devices['Desktop Firefox'] },
  { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
];
const viewports = [
  {
    name: 'mobile-375',
    use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
  },
  { name: 'tablet-768', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 768, height: 1024 }, hasTouch: true } },
  { name: 'desktop-1280', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1280, height: 800 } } },
];

export default defineConfig({
  testDir: './tests/e2e',
  /* Keep Playwright's output separate so it never wipes test-results/agent-browser/ */
  outputDir: './test-results/playwright',
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: process.env.CI ? 'html' : [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    baseURL,
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },

  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/, use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    // settings.spec.ts changes store-wide settings (name, currency format), so it runs only after
    // every other spec has finished, in its own "-settings" projects.
    ...viewports.map((v) => ({ name: v.name, use: v.use, dependencies: ['setup'], testIgnore: [SETTINGS_SPEC, CROSS_BROWSER_SPEC] })),
    ...viewports.map((v) => ({
      name: `${v.name}-settings`,
      use: v.use,
      testMatch: SETTINGS_SPEC,
      dependencies: viewports.map((d) => d.name),
    })),
    ...(process.env.CROSS_BROWSER ? browsers.map((b) => ({ ...b, testMatch: CROSS_BROWSER_SPEC })) : []),
  ],

  /* Run your local dev server before starting the tests. See https://playwright.dev/docs/test-webserver */
  webServer: {
    command: 'npm run db:seed && npm run dev',
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
