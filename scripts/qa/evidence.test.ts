import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assessSmoke,
  browserSelectors,
  harnessDigest,
  verifyVendoredSkills,
  fileHash,
  type BrowserBinding,
  type BrowserReport,
} from "./evidence.ts";

const binding: BrowserBinding = {
  version: 1,
  smokeOnly: true,
  sourceSha: "source-a",
  harnessBefore: "harness-a",
  harnessAfter: "harness-a",
  reportSha256: "report-a",
  exitCode: 0,
  startedAt: "2026-12-07T10:00:01Z",
  finishedAt: "2026-12-07T10:00:10Z",
};
const report: BrowserReport = {
  stats: { expected: 2, unexpected: 0, skipped: 0, flaky: 0, startTime: "2026-12-07T10:00:02Z" },
  errors: [],
  suites: [
    {
      specs: ["IQA-ENV-01", "IQA-ENV-02"].map((title) => ({
        title,
        file: "environment-smoke.spec.ts",
        tests: [
          {
            projectName: "qa-chromium",
            status: "expected",
            results: [{ status: "passed", retry: 0 }],
          },
        ],
      })),
    },
  ],
};
const input = () => ({
  binding: structuredClone(binding),
  report: structuredClone(report),
  reportHash: "report-a",
  currentHarness: "harness-a",
  sourceSha: "source-a",
  preparedAt: "2026-12-07T10:00:00Z",
});

it("accepts a complete, unretried environment smoke bound to the exact source, report and harness", () => {
  assert.equal(assessSmoke(input()).ready, true);
});
it("rejects stale source, altered tests, altered report and incomplete run provenance", () => {
  for (const change of [
    { sourceSha: "source-b" },
    { harnessAfter: "harness-b" },
    { reportSha256: "other-report" },
    { finishedAt: undefined },
    { smokeOnly: false },
    { exitCode: 1 },
  ]) {
    const data = input();
    Object.assign(data.binding, change);
    assert.equal(assessSmoke(data).ready, false);
  }
  assert.equal(assessSmoke({ ...input(), currentHarness: "changed-after-run" }).ready, false);
  assert.equal(assessSmoke({ ...input(), preparedAt: "2026-12-07T10:00:03Z" }).ready, false);
});
it("rejects an unrelated green report even when its counters and timestamps look valid", () => {
  const data = input();
  data.report.suites![0]!.specs![0]!.file = "some-other-suite.spec.ts";
  assert.equal(assessSmoke(data).ready, false);
  const missing = input();
  missing.report.suites = [];
  assert.equal(assessSmoke(missing).ready, false);
});
it("keeps retries, skips and missing environment cases from becoming readiness evidence", () => {
  const retried = input();
  retried.report.suites![0]!.specs![0]!.tests[0]!.results[0]!.retry = 1;
  assert.equal(assessSmoke(retried).ready, false);
  for (const stats of [{ skipped: 1 }, { flaky: 1 }, { unexpected: 1 }]) {
    const data = input();
    Object.assign(data.report.stats!, stats);
    assert.equal(assessSmoke(data).ready, false);
  }
});
it("refuses overriding the isolated config, reporter, browser project or output target through CLI arguments", () => {
  assert.deepEqual(browserSelectors(["--project=qa-firefox"]), ["--project=qa-firefox"]);
  for (const args of [
    ["--config", "playwright.config.ts"],
    ["--project=chromium"],
    ["--output", "/tmp/other-report"],
    ["--reporter=list"],
    ["--list"],
  ]) {
    assert.throws(() => browserSelectors(args));
  }
});
it("detects a changed uncommitted harness file", () => {
  const root = mkdtempSync(join(tmpdir(), "waldorf-qa-digest-"));
  try {
    mkdirSync(join(root, "scripts/qa"), { recursive: true });
    const file = join(root, "scripts/qa/example.ts");
    writeFileSync(file, "first version");
    const first = harnessDigest(root);
    writeFileSync(file, "changed version");
    assert.notEqual(harnessDigest(root), first);
  } finally {
    rmSync(root, { recursive: true });
  }
});

it("keeps every installed public skill file pinned", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  assert.ok(verifyVendoredSkills(root) > 0);
});

it("keeps the two installed BMAD SemVer helpers identical", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  assert.equal(
    fileHash(join(root, ".agents/skills/bmad/scripts/bmod_utils.py")),
    fileHash(join(root, "_bmad/scripts/bmod_utils.py")),
  );
});

it("rejects edited and extra files in a vendor directory with privacy exceptions", () => {
  const root = mkdtempSync(join(tmpdir(), "waldorf-qa-vendor-"));
  try {
    mkdirSync(join(root, ".agents/skills/bmad-example"), { recursive: true });
    mkdirSync(join(root, "_bmad"));
    const path = ".agents/skills/bmad-example/SKILL.md";
    writeFileSync(join(root, path), "Public source documentation");
    writeFileSync(
      join(root, "_bmad/skill-sources.json"),
      JSON.stringify({
        sources: [{ skills: ["bmad-example"], files: { [path]: fileHash(join(root, path)) } }],
      }),
    );
    assert.equal(verifyVendoredSkills(root), 1);
    writeFileSync(join(root, path), "Changed source");
    assert.throws(() => verifyVendoredSkills(root));
    writeFileSync(join(root, path), "Public source documentation");
    writeFileSync(join(root, ".agents/skills/bmad-example/SKILL.md.extra"), "Unexpected file");
    assert.throws(() => verifyVendoredSkills(root));
  } finally {
    rmSync(root, { recursive: true });
  }
});
