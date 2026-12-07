import { defineConfig, devices } from "@playwright/test";
import { join } from "node:path";
import { assertRunningStack, CONFIG, qaEnvironment, RUNTIME } from "./scripts/qa/cli.ts";
import { firefoxLaunchOptions } from "./scripts/verification/firefox-launch.ts";

qaEnvironment();
assertRunningStack();

export default defineConfig({
  testDir: "./tests/independent/browser",
  outputDir: join(RUNTIME, "browser-results"),
  fullyParallel: false,
  forbidOnly: true,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  reporter: [["list"], ["json", { outputFile: join(RUNTIME, "browser-results.json") }]],
  use: {
    baseURL: `http://127.0.0.1:${CONFIG.ports.app}`,
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "qa-chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "qa-firefox",
      use: { ...devices["Desktop Firefox"], launchOptions: firefoxLaunchOptions() },
    },
    { name: "qa-mobile-chrome", use: { ...devices["Pixel 7"] } },
  ],
});
