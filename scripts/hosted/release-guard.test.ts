import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decideEnabled,
  decideNotOlder,
  decideReachable,
  decideTrigger,
  decideValidated,
  main,
  readProduction,
  type CheckRun,
  type CiRun,
  type MergedPull,
  type ReleaseGuardDeps,
  type WorkflowRun,
} from "./release-guard.ts";

const REPO = "owner-example/app-example";
const COMMIT = "a".repeat(40);
const OLDER = "b".repeat(40);
const HEAD = "c".repeat(40);
const goodRun: WorkflowRun = {
  name: "CI",
  conclusion: "success",
  event: "push",
  head_branch: "main",
  head_sha: COMMIT,
  head_repository: { full_name: REPO },
};
const trigger = (run: Partial<WorkflowRun>) =>
  decideTrigger({
    eventName: "workflow_run",
    repository: REPO,
    ref: "refs/heads/main",
    sha: "",
    workflowRun: { ...goodRun, ...run },
  });

describe("release guard decisions (FR2.1, FR2.9, NFR2.9, NFR4.12)", () => {
  it("skips when HOSTED_RELEASE_ENABLED is not true", () => {
    for (const value of [undefined, "", "false", "TRUE"]) {
      assert.equal(decideEnabled(value)?.kind, "skip", String(value));
    }
    assert.equal(decideEnabled("true"), undefined);
  });

  it("skips an automatic start when any trigger field is wrong, and fixes the commit when all are right", () => {
    assert.deepEqual(trigger({}), { kind: "go", commit: COMMIT });
    for (const wrong of [
      { conclusion: "failure" },
      { event: "pull_request" },
      { head_repository: { full_name: "someone-else/app-example" } },
      { head_branch: "feature" },
      { name: "Other" },
    ] satisfies Partial<WorkflowRun>[]) {
      assert.equal(trigger(wrong).kind, "skip", JSON.stringify(wrong));
    }
    assert.equal(trigger({ head_sha: "short" }).kind, "refuse");
  });

  it("refuses a hand start off main, takes the tip of main otherwise, and skips other events", () => {
    const hand = (ref: string) =>
      decideTrigger({ eventName: "workflow_dispatch", repository: REPO, ref, sha: COMMIT });
    assert.equal(hand("refs/heads/feature").kind, "refuse");
    assert.deepEqual(hand("refs/heads/main"), { kind: "go", commit: COMMIT });
    assert.equal(
      decideTrigger({ eventName: "pull_request", repository: REPO, ref: "", sha: COMMIT }).kind,
      "skip",
    );
  });

  const ciRun = (extra: Partial<CiRun> = {}): CiRun => ({
    status: "completed",
    conclusion: "success",
    event: "push",
    head_branch: "main",
    head_sha: COMMIT,
    head_repository: { full_name: REPO },
    ...extra,
  });
  const pull: MergedPull = {
    merged_at: "2026-12-10T10:00:00Z",
    merge_commit_sha: COMMIT,
    base: { ref: "main", repo: { full_name: REPO } },
    head: { sha: HEAD },
  };
  const passed: CheckRun[] = [{ name: "Validate", status: "completed", conclusion: "success" }];
  const validated = (input: {
    ciRuns?: CiRun[];
    pulls?: MergedPull[];
    checks?: CheckRun[];
    treeOf?: (sha: string) => string | undefined;
  }) =>
    decideValidated({
      commit: COMMIT,
      repository: REPO,
      ciRuns: input.ciRuns ?? [ciRun()],
      pulls: input.pulls ?? [pull],
      validateChecks: () => input.checks ?? passed,
      treeOf: input.treeOf ?? (() => "same-tree"),
    });

  it("accepts a commit whose CI push run and merged pull request's Validate check both passed", () => {
    assert.deepEqual(validated({}), { kind: "go", commit: COMMIT });
  });

  it("refuses when the validated-commit evidence is missing, in progress or failed", () => {
    const none = validated({ ciRuns: [] });
    assert.equal(none.kind, "refuse");
    const waiting = validated({ ciRuns: [ciRun({ status: "in_progress", conclusion: null })] });
    assert.match((waiting as { reason: string }).reason, /in progress.*re-run once Validate/);
    assert.equal(validated({ ciRuns: [ciRun({ conclusion: "failure" })] }).kind, "refuse");
    assert.equal(validated({ ciRuns: [ciRun({ head_branch: "feature" })] }).kind, "refuse");
    assert.equal(validated({ pulls: [] }).kind, "refuse");
    assert.equal(validated({ checks: [] }).kind, "refuse");
    assert.equal(
      validated({ checks: [{ name: "Validate", status: "completed", conclusion: "failure" }] })
        .kind,
      "refuse",
    );
  });

  it("refuses when the merged files differ from the files Validate checked, or cannot be compared", () => {
    const behind = validated({ treeOf: (sha) => `tree-${sha}` });
    assert.equal(behind.kind, "refuse");
    assert.match((behind as { reason: string }).reason, /behind main/);
    assert.equal(validated({ treeOf: () => undefined }).kind, "refuse");
  });

  it("refuses a commit that is not reachable from main", () => {
    assert.equal(decideReachable(COMMIT, 0).kind, "go");
    assert.equal(decideReachable(COMMIT, 1).kind, "refuse");
  });

  it("passes when no production deployment exists yet", () => {
    assert.deepEqual(readProduction({ targets: {} }), { kind: "none" });
    for (const answer of [null, {}, { targets: null }, { name: "x" }]) {
      assert.deepEqual(readProduction(answer), { kind: "unreadable" }, JSON.stringify(answer));
    }
    assert.equal(decideNotOlder(COMMIT, { kind: "unreadable" }, () => true).kind, "refuse");
    assert.equal(decideNotOlder(COMMIT, { kind: "none" }, () => false).kind, "go");
  });

  it("refuses a production deployment without commit metadata", () => {
    for (const meta of [{}, { githubCommitSha: "nope" }]) {
      assert.deepEqual(readProduction({ targets: { production: { meta } } }), {
        kind: "unknown-commit",
      });
    }
    const outcome = decideNotOlder(COMMIT, { kind: "unknown-commit" }, () => true);
    assert.equal(outcome.kind, "refuse");
    assert.match((outcome as { reason: string }).reason, /recovering a deployment/);
  });

  it("refuses a commit older than the deployed one, and accepts an equal or newer one", () => {
    const deployed = readProduction({
      targets: { production: { meta: { githubCommitSha: OLDER } } },
    });
    assert.deepEqual(deployed, { kind: "deployed", commit: OLDER });
    assert.equal(decideNotOlder(COMMIT, deployed, () => false).kind, "refuse");
    assert.equal(decideNotOlder(COMMIT, deployed, () => true).kind, "go");
    assert.equal(decideNotOlder(OLDER, deployed, () => false).kind, "go");
  });
});

function world(options: {
  environment?: Record<string, string>;
  event?: unknown;
  api?: (url: string) => { status: number; body: unknown };
  gitExit?: (args: readonly string[]) => number;
}) {
  const outputs: Record<string, string> = {};
  const lines: string[] = [];
  const urls: string[] = [];
  const deps: ReleaseGuardDeps = {
    environment: {
      HOSTED_RELEASE_ENABLED: "true",
      GITHUB_EVENT_NAME: "workflow_run",
      GITHUB_EVENT_PATH: "event.json",
      GITHUB_REPOSITORY: REPO,
      GITHUB_REF: "refs/heads/main",
      GITHUB_SHA: COMMIT,
      GITHUB_TOKEN: "token-for-tests",
      ...options.environment,
    },
    readEvent: () => options.event ?? { workflow_run: goodRun },
    fetch: async (url) => {
      urls.push(url);
      const answer = options.api?.(url) ?? { status: 404, body: {} };
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    },
    git: options.gitExit ?? (() => 0),
    setOutput: (name, value) => void (outputs[name] = value),
    log: (line) => lines.push(line),
  };
  return { deps, outputs, lines, urls };
}

const happyApi = (url: string) => {
  if (url.includes("/actions/workflows/"))
    return {
      status: 200,
      body: {
        workflow_runs: [
          {
            status: "completed",
            conclusion: "success",
            event: "push",
            head_branch: "main",
            head_sha: COMMIT,
            head_repository: { full_name: REPO },
          },
        ],
      },
    };
  if (url.includes("/pulls"))
    return {
      status: 200,
      body: [
        {
          merged_at: "x",
          merge_commit_sha: COMMIT,
          base: { ref: "main", repo: { full_name: REPO } },
          head: { sha: HEAD },
        },
      ],
    };
  if (url.includes("/git/commits/")) return { status: 200, body: { tree: { sha: "same" } } };
  return {
    status: 200,
    body: { check_runs: [{ name: "Validate", status: "completed", conclusion: "success" }] },
  };
};

describe("release guard command", () => {
  it("trigger phase: passes with the commit as output, and prints no token", async () => {
    const w = world({ api: happyApi });
    assert.equal(await main(["--phase", "trigger"], w.deps), 0);
    assert.deepEqual(w.outputs, { release: "true", commit: COMMIT });
    assert.equal(w.lines.join("\n").includes("token-for-tests"), false);
  });

  it("trigger phase: a disabled switch ends skipped with exit 0 and no API call", async () => {
    const w = world({ environment: { HOSTED_RELEASE_ENABLED: "false" } });
    assert.equal(await main(["--phase", "trigger"], w.deps), 0);
    assert.equal(w.outputs.release, "false");
    assert.deepEqual(w.urls, []);
  });

  it("trigger phase: an API failure or missing evidence refuses with exit 1", async () => {
    const down = world({ api: () => ({ status: 500, body: {} }) });
    assert.equal(await main(["--phase", "trigger"], down.deps), 1);
    assert.equal(down.outputs.release, "false");
    const missing = world({
      api: (url) =>
        url.includes("/actions/") ? { status: 200, body: { workflow_runs: [] } } : happyApi(url),
    });
    assert.equal(await main(["--phase", "trigger"], missing.deps), 1);
  });

  it("release phase: checks reachability and the deployed commit through the Vercel API", async () => {
    const project = { targets: { production: { meta: { githubCommitSha: OLDER } } } };
    const w = world({
      environment: {
        VERCEL_PROJECT_ID: "prj_x",
        VERCEL_ORG_ID: "team_x",
        VERCEL_TOKEN: "vercel-token-for-tests",
      },
      api: () => ({ status: 200, body: project }),
    });
    assert.equal(await main(["--phase", "release", "--commit", COMMIT], w.deps), 0);
    assert.ok(w.urls[0]!.includes("teamId=team_x"));
    const old = world({
      environment: { VERCEL_PROJECT_ID: "prj_x", VERCEL_TOKEN: "t" },
      api: () => ({ status: 200, body: project }),
      gitExit: (args) => (args.includes("origin/main") ? 0 : 1),
    });
    assert.equal(await main(["--phase", "release", "--commit", COMMIT], old.deps), 1);
    assert.equal(old.urls[0]!.includes("teamId"), false);
    const off = world({ gitExit: () => 1 });
    assert.equal(await main(["--phase", "release", "--commit", COMMIT], off.deps), 1);
    assert.deepEqual(off.urls, []);
  });

  it("refuses a missing phase, a bad commit and missing Vercel settings", async () => {
    assert.equal(await main([], world({}).deps), 1);
    assert.equal(await main(["--phase", "release", "--commit", "x"], world({}).deps), 1);
    assert.equal(await main(["--phase", "release", "--commit", COMMIT], world({}).deps), 1);
  });
});
