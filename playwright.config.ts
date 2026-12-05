import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { parseEnvFile, PUBLIC_ENV_FILE, SERVICE_ENV_FILE } from "./scripts/db/common.ts";
import { firefoxLaunchOptions } from "./scripts/verification/firefox-launch.ts";
import { selectedBrowserProjects } from "./tests/browser/support/projects.ts";

const basePort = Number(process.env.APP_PORT ?? 3100);

/** Values the local stack wrote with `npm run db:start` (git-ignored); absent when no stack is running. */
function stackFile(path: string): Record<string, string> {
  try {
    return parseEnvFile(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}
const stack = { ...stackFile(PUBLIC_ENV_FILE), ...stackFile(SERVICE_ENV_FILE) };
// One generated secret for every server of this run: never a fixed value, never written anywhere.
const sessionSecret = process.env.APP_SESSION_SECRET ?? randomBytes(32).toString("hex");
// An invented family fingerprint key for this run's test servers (data safety U2): generated, never the owner's own key,
// never written anywhere. The test servers use worker schemas only, so the owner's data never meets it.
const testFingerprintKey = randomBytes(32).toString("hex");

const serverEnvironment = (port: number, schema: string) => ({
  ...process.env,
  APP_HOST: "127.0.0.1",
  APP_PORT: String(port),
  // Every server talks to the local stack, in the schema its browser project owns (tests/browser/support/projects.ts).
  SUPABASE_URL: process.env.SUPABASE_URL ?? stack.SUPABASE_URL ?? "",
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY ?? stack.SUPABASE_ANON_KEY ?? "",
  SUPABASE_SERVICE_ROLE_KEY:
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? stack.SUPABASE_SERVICE_ROLE_KEY ?? "",
  DATABASE_SCHEMA: schema,
  APP_SESSION_SECRET: sessionSecret,
  FAMILY_FINGERPRINT_KEY: testFingerprintKey,
  APP_PUBLIC_URL: `http://127.0.0.1:${port}`,
  SMTP_HOST: process.env.SMTP_HOST ?? stack.SMTP_HOST ?? "127.0.0.1",
  SMTP_PORT: process.env.SMTP_PORT ?? stack.SMTP_PORT ?? "54325",
  SMTP_FROM: process.env.SMTP_FROM ?? "no-reply@example.test",
});

// VERIFY_BROWSER_PROJECTS narrows the run (CI pull requests: Chromium only); unset means every project.
const selected = selectedBrowserProjects(process.env.VERIFY_BROWSER_PROJECTS);
const isSelected = (name: string) => selected.some((project) => project.name === name);

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: selected.map(({ portOffset, schema }) => ({
    command: "npm run start",
    env: serverEnvironment(basePort + portOffset, schema),
    url: `http://127.0.0.1:${basePort + portOffset}/api/readiness`,
    reuseExistingServer: false,
    timeout: 120_000,
  })),
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${basePort}` },
    },
    {
      name: "firefox",
      use: {
        ...devices["Desktop Firefox"],
        baseURL: `http://127.0.0.1:${basePort + 1}`,
        launchOptions: firefoxLaunchOptions(),
      },
    },
    {
      name: "mobile-chrome",
      use: { ...devices["Pixel 7"], baseURL: `http://127.0.0.1:${basePort + 2}` },
    },
  ].filter((project) => isSelected(project.name)),
});
