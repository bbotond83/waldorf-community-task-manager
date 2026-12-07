import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, RUNTIME, APP, CONFIG, qaEnvironment, assertRunningStack } from "./cli.ts";
import { cleanProcessEnvironment } from "./environment.ts";
import {
  browserSelectors,
  fileHash,
  harnessDigest,
  verifyVendoredSkills,
  type BrowserBinding,
} from "./evidence.ts";

const args = process.argv.slice(2);
const smokeOnly = args[0] === "--smoke";
const selectors = browserSelectors(smokeOnly ? args.slice(1) : args);
verifyVendoredSkills(ROOT);
qaEnvironment();
assertRunningStack();
const state = JSON.parse(readFileSync(join(RUNTIME, "state.json"), "utf8"));
if (
  fileHash(join(ROOT, "package-lock.json")) !== state.lockfileSha256 ||
  fileHash(join(APP, "package-lock.json")) !== state.lockfileSha256
)
  throw new Error("QA_LOCK_MISMATCH");
const report = join(RUNTIME, "browser-results.json");
const bindingFile = join(RUNTIME, "browser-binding.json");
// Old successes must not survive a launch failure or partial new run.
rmSync(report, { force: true });
const binding: BrowserBinding = {
  version: 1,
  smokeOnly,
  sourceSha: CONFIG.sourceSha,
  harnessBefore: harnessDigest(ROOT),
  startedAt: new Date().toISOString(),
};
writeFileSync(bindingFile, JSON.stringify(binding, null, 2) + "\n", { mode: 0o600 });
const result = spawnSync(
  process.execPath,
  [
    join(ROOT, "node_modules/playwright/cli.js"),
    "test",
    "--config",
    "playwright.independent.config.ts",
    ...(smokeOnly ? ["environment-smoke.spec.ts"] : []),
    ...selectors,
  ],
  {
    cwd: ROOT,
    env: cleanProcessEnvironment(process.env, {}),
    stdio: "inherit",
  },
);
binding.finishedAt = new Date().toISOString();
binding.exitCode = result.status ?? 1;
binding.harnessAfter = harnessDigest(ROOT);
if (existsSync(report)) binding.reportSha256 = fileHash(report);
writeFileSync(bindingFile, JSON.stringify(binding, null, 2) + "\n", { mode: 0o600 });
process.exitCode = binding.exitCode;
