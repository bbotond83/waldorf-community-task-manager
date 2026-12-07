import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

export const ENVIRONMENT_CASES = ["IQA-ENV-01", "IQA-ENV-02"];
export const QA_PROJECTS = ["qa-chromium", "qa-firefox", "qa-mobile-chrome"];
export const fileHash = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

/** Public upstream manuals have narrow privacy exceptions; fail if their pinned installation changes. */
export function verifyVendoredSkills(root: string): number {
  const manifest = JSON.parse(readFileSync(join(root, "_bmad/skill-sources.json"), "utf8")) as {
    sources: { skills: string[]; files: Record<string, string> }[];
  };
  let count = 0;
  for (const source of manifest.sources) {
    const actual: string[] = [];
    const visit = (directory: string) => {
      for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
        const path = `${directory}/${entry.name}`;
        if (entry.isSymbolicLink()) throw new Error("QA_VENDOR_SYMLINK_REFUSED");
        if (entry.isDirectory()) visit(path);
        else actual.push(path);
      }
    };
    for (const skill of source.skills) {
      if (!/^(bmad(?:-[a-z0-9-]+)?|bmod-[a-z0-9-]+)$/.test(skill))
        throw new Error("QA_VENDOR_PATH_REFUSED");
      visit(`.agents/skills/${skill}`);
    }
    if (
      JSON.stringify(actual.sort()) !== JSON.stringify(Object.keys(source.files).sort()) ||
      actual.some((path) => fileHash(join(root, path)) !== source.files[path])
    ) {
      throw new Error("QA_VENDOR_INTEGRITY_FAILED: update upstream source pins only after review");
    }
    count += actual.length;
  }
  return count;
}

/** Git HEAD alone does not identify a newly installed, uncommitted harness. */
export function harnessDigest(root: string): string {
  const files: string[] = [];
  const add = (path: string) => {
    if (!existsSync(path)) return;
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (entry.isSymbolicLink()) throw new Error("QA_HARNESS_SYMLINK_REFUSED");
      if (entry.isDirectory()) add(child);
      else files.push(child);
    }
  };
  for (const directory of [
    "scripts/qa",
    "tests/independent",
    "verification/independent",
    "_bmad/custom",
  ])
    add(join(root, directory));
  for (const name of [
    "waldorf-qa",
    "waldorf-qa-domain",
    "waldorf-qa-explore",
    "waldorf-qa-evidence",
  ])
    add(join(root, ".agents/skills", name));
  for (const path of [
    "package.json",
    "package-lock.json",
    "scripts/verification/firefox-launch.ts",
    "scripts/db/common.ts",
    "src/runtime/database/redact.ts",
    "playwright.independent.config.ts",
    "_bmad/skill-sources.json",
    ".codex/agents/playwright_test_planner.toml",
    ".codex/agents/playwright_test_generator.toml",
  ]) {
    if (existsSync(join(root, path))) files.push(join(root, path));
  }
  const digest = createHash("sha256");
  for (const path of files.sort()) digest.update(`${relative(root, path)}\0${fileHash(path)}\n`);
  return digest.digest("hex");
}

export function browserSelectors(args: string[]): string[] {
  const output: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const argument = args[index]!;
    if (argument.startsWith("--project=")) {
      if (!QA_PROJECTS.includes(argument.slice(10))) throw new Error("QA_BROWSER_PROJECT_REFUSED");
      output.push(argument);
    } else if (argument === "--grep" && args[index + 1] !== undefined)
      output.push(argument, args[++index]!);
    else
      throw new Error(
        "QA_BROWSER_ARGUMENT_REFUSED: only --project=qa-... and --grep <pattern> are supported",
      );
  }
  return output;
}

export interface BrowserBinding {
  version: 1;
  smokeOnly: boolean;
  sourceSha: string;
  harnessBefore: string;
  harnessAfter?: string;
  startedAt: string;
  finishedAt?: string;
  exitCode?: number;
  reportSha256?: string;
}
export interface BrowserReport {
  stats?: {
    expected?: number;
    unexpected?: number;
    skipped?: number;
    flaky?: number;
    startTime?: string;
  };
  errors?: unknown[];
  suites?: {
    suites?: BrowserReport["suites"];
    specs?: {
      title: string;
      file: string;
      tests: {
        projectName: string;
        status: string;
        results: { status: string; retry: number }[];
      }[];
    }[];
  }[];
}

export function assessSmoke(input: {
  binding: BrowserBinding;
  report: BrowserReport;
  reportHash: string;
  currentHarness: string;
  sourceSha: string;
  preparedAt: string;
}) {
  const { binding, report } = input;
  const expected = report.stats?.expected ?? 0;
  const failures = (report.stats?.unexpected ?? 0) + (report.errors?.length ?? 0);
  const skipped = report.stats?.skipped ?? 0;
  const flaky = report.stats?.flaky ?? 0;
  const start = Date.parse(report.stats?.startTime ?? "");
  const fresh =
    start >= Date.parse(input.preparedAt) &&
    start >= Date.parse(binding.startedAt) &&
    start <= Date.parse(binding.finishedAt ?? "");
  const bound =
    binding.version === 1 &&
    binding.smokeOnly &&
    binding.exitCode === 0 &&
    binding.sourceSha === input.sourceSha &&
    binding.reportSha256 === input.reportHash &&
    binding.harnessBefore === input.currentHarness &&
    binding.harnessAfter === input.currentHarness;
  const cases: { id: string; project: string; passed: boolean }[] = [];
  const walk = (suites: BrowserReport["suites"]) => {
    for (const suite of suites ?? []) {
      for (const spec of suite.specs ?? []) {
        const id = /^IQA-ENV-\d+/.exec(spec.title)?.[0] ?? "unknown";
        for (const test of spec.tests)
          cases.push({
            id,
            project: test.projectName,
            passed:
              /(?:^|\/)environment-smoke\.spec\.ts$/.test(spec.file) &&
              test.status === "expected" &&
              test.results.length === 1 &&
              test.results[0]?.status === "passed" &&
              test.results[0]?.retry === 0,
          });
      }
      walk(suite.suites);
    }
  };
  walk(report.suites);
  const projects = [...new Set(cases.map((row) => row.project))];
  const complete =
    projects.length > 0 &&
    cases.length === expected &&
    cases.length === projects.length * ENVIRONMENT_CASES.length &&
    cases.every((row) => row.passed && ENVIRONMENT_CASES.includes(row.id)) &&
    projects.every(
      (project) =>
        QA_PROJECTS.includes(project) &&
        ENVIRONMENT_CASES.every(
          (id) => cases.filter((row) => row.project === project && row.id === id).length === 1,
        ),
    );
  return {
    ready: Boolean(fresh && bound && complete && !failures && !skipped && !flaky),
    expected,
    failures,
    skipped,
    flaky,
    fresh,
    bound,
    complete,
    cases,
    startedAt: report.stats?.startTime,
  };
}
