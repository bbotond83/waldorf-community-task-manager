import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { parseArguments, runAsCommand, type Log } from "../db/common.ts";

/**
 * The checks of the hosted release (free hosting, FR2.1, FR2.9, NFR2.9, NFR4.12; cicd-pipeline.md stages 1, 2, 4
 * and 5). The decisions are pure functions; the command around them reads the GitHub event, asks the GitHub and
 * Vercel APIs through an injected `fetch`, and asks git through an injected runner.
 *
 * Two phases, because the owner's approval sits between them:
 *
 * - `--phase trigger` (guard job, outside the protected environment, no secret): the release switch, the trigger
 *   fields and the validated commit. It writes `release=true|false` and `commit=<sha>` to the step outputs.
 *   A disabled switch or an event that is not a release ends with `release=false` and exit 0 (skipped, nothing
 *   changed); a hand start off `main` or a commit that was not validated is refused with exit 1.
 * - `--phase release` (release job, after approval): the commit is reachable from `origin/main`, and it is not
 *   older than the commit of the current production deployment.
 *
 * Every refusal is one plain line; no token, address or server text is printed.
 */

export const RELEASE_WORKFLOW_SOURCE = "CI";
export const VALIDATE_CHECK = "Validate";
const SHA = /^[0-9a-f]{40}$/;

export type Decision =
  | { kind: "go"; commit: string }
  | { kind: "skip"; reason: string }
  | { kind: "refuse"; reason: string };

/** Step 1: the repository variable HOSTED_RELEASE_ENABLED switches releases on (owner answer Q2). */
export function decideEnabled(value: string | undefined): Decision | undefined {
  return value?.trim() === "true"
    ? undefined
    : { kind: "skip", reason: "releases are switched off (HOSTED_RELEASE_ENABLED is not true)" };
}

export type WorkflowRun = {
  name?: string;
  conclusion?: string | null;
  event?: string;
  head_branch?: string | null;
  head_sha?: string;
  head_repository?: { full_name?: string } | null;
};

export type TriggerInput = {
  eventName: string;
  repository: string;
  ref: string;
  /** The commit GitHub started the run on: the tip of the ref for a hand start. */
  sha: string;
  workflowRun?: WorkflowRun;
};

/**
 * Step 2: the trigger fields fix the release commit. An automatic start needs a successful `push` run of the CI
 * workflow on `main` of this very repository: a fork's pull request can carry a branch called `main`, so the source
 * repository is checked too. A hand start must be on `refs/heads/main`.
 */
export function decideTrigger(input: TriggerInput): Decision {
  if (input.eventName === "workflow_run") {
    const run = input.workflowRun ?? {};
    if (run.name !== RELEASE_WORKFLOW_SOURCE)
      return { kind: "skip", reason: "the triggering workflow is not CI" };
    if (run.conclusion !== "success")
      return { kind: "skip", reason: "the triggering CI run did not succeed" };
    if (run.event !== "push")
      return { kind: "skip", reason: "the triggering CI run was not a push" };
    if (run.head_repository?.full_name !== input.repository)
      return { kind: "skip", reason: "the triggering CI run came from another repository" };
    if (run.head_branch !== "main")
      return { kind: "skip", reason: "the triggering CI run was not on main" };
    if (!SHA.test(run.head_sha ?? ""))
      return { kind: "refuse", reason: "the triggering CI run has no commit" };
    return { kind: "go", commit: run.head_sha! };
  }
  if (input.eventName === "workflow_dispatch") {
    if (input.ref !== "refs/heads/main")
      return { kind: "refuse", reason: "a release can only be started by hand on main" };
    if (!SHA.test(input.sha)) return { kind: "refuse", reason: "the start has no commit" };
    return { kind: "go", commit: input.sha };
  }
  return { kind: "skip", reason: `the event ${input.eventName} does not start a release` };
}

export type CiRun = {
  status?: string;
  conclusion?: string | null;
  event?: string;
  head_branch?: string | null;
  head_sha?: string;
  head_repository?: { full_name?: string } | null;
};
export type MergedPull = {
  merged_at?: string | null;
  merge_commit_sha?: string | null;
  base?: { ref?: string; repo?: { full_name?: string } | null };
  head?: { sha?: string };
};
export type CheckRun = { name?: string; status?: string; conclusion?: string | null };

const NOT_VALIDATED = "re-run once Validate has passed for this commit";

/**
 * Step 3 (deviation 1 of the plan): the release commit is validated when the CI workflow's `push` run for exactly this
 * commit on `main` of this repository concluded `success`, and the pull request merged as this commit has a successful
 * `Validate` check on its head commit. The merged commit must also hold exactly the same files (git tree) as that head,
 * so a branch that was behind `main` when it was checked cannot pass. A run in progress, failed or missing refuses the
 * release.
 */
export function decideValidated(input: {
  commit: string;
  repository: string;
  ciRuns: readonly CiRun[];
  pulls: readonly MergedPull[];
  validateChecks: (headSha: string) => readonly CheckRun[];
  /** The git tree of a commit: the exact files it holds. */
  treeOf: (sha: string) => string | undefined;
}): Decision {
  const pushRuns = input.ciRuns.filter(
    (run) =>
      run.head_sha === input.commit &&
      run.event === "push" &&
      run.head_branch === "main" &&
      run.head_repository?.full_name === input.repository,
  );
  if (!pushRuns.some((run) => run.status === "completed" && run.conclusion === "success")) {
    const waiting = pushRuns.some((run) => run.status !== "completed");
    return {
      kind: "refuse",
      reason: `${waiting ? "the CI run for this commit is still in progress" : "no successful CI push run for this commit"}; ${NOT_VALIDATED}`,
    };
  }
  const pull = input.pulls.find(
    (entry) =>
      Boolean(entry.merged_at) &&
      entry.merge_commit_sha === input.commit &&
      entry.base?.ref === "main" &&
      entry.base?.repo?.full_name === input.repository,
  );
  if (!pull || !SHA.test(pull.head?.sha ?? "")) {
    return {
      kind: "refuse",
      reason: `no pull request was merged as this commit; ${NOT_VALIDATED}`,
    };
  }
  const checks = input
    .validateChecks(pull.head!.sha!)
    .filter((check) => check.name === VALIDATE_CHECK);
  if (!checks.some((check) => check.status === "completed" && check.conclusion === "success")) {
    return {
      kind: "refuse",
      reason: `the pull request's Validate check has not passed; ${NOT_VALIDATED}`,
    };
  }
  const merged = input.treeOf(input.commit);
  if (!merged || merged !== input.treeOf(pull.head!.sha!)) {
    return {
      kind: "refuse",
      reason:
        "the merged files differ from the files Validate checked (the branch was behind main); update the branch, let Validate pass and merge again",
    };
  }
  return { kind: "go", commit: input.commit };
}

/** Step 4: the commit must be on `main` (exit code of `git merge-base --is-ancestor <commit> origin/main`). */
export function decideReachable(commit: string, ancestorExitCode: number): Decision {
  return ancestorExitCode === 0
    ? { kind: "go", commit }
    : { kind: "refuse", reason: "the release commit is not reachable from origin/main" };
}

export type Production =
  | { kind: "none" }
  | { kind: "unreadable" }
  | { kind: "unknown-commit" }
  | { kind: "deployed"; commit: string };

/**
 * Step 5: never replace a newer deployment with an older commit. No production deployment yet passes (first release).
 * A production deployment without `githubCommitSha` is refused, because its commit is unknown (runbook: recovery).
 * Otherwise the release commit must equal the deployed one or descend from it (`isAncestor(deployed, release)`).
 */
export function decideNotOlder(
  commit: string,
  production: Production,
  isAncestor: (older: string, newer: string) => boolean,
): Decision {
  if (production.kind === "none") return { kind: "go", commit };
  if (production.kind === "unreadable") {
    return {
      kind: "refuse",
      reason:
        "the Vercel answer has no list of deployment targets, so the deployed commit is unknown",
    };
  }
  if (production.kind === "unknown-commit") {
    return {
      kind: "refuse",
      reason:
        "the current production deployment has no githubCommitSha; see the runbook section on recovering a deployment without metadata",
    };
  }
  if (production.commit === commit || isAncestor(production.commit, commit)) {
    return { kind: "go", commit };
  }
  return {
    kind: "refuse",
    reason: "the release commit is older than the deployed commit or not descended from it",
  };
}

/**
 * The current production deployment of the Vercel project, from the project's `targets.production` entry. "No
 * deployment yet" is only a `targets` object without `production`; an answer without `targets` is not understood.
 */
export function readProduction(project: unknown): Production {
  const targets = (project as { targets?: unknown } | null)?.targets;
  if (!targets || typeof targets !== "object") return { kind: "unreadable" };
  const production = (targets as { production?: unknown }).production as
    { meta?: { githubCommitSha?: unknown } } | null | undefined;
  if (!production) return { kind: "none" };
  const sha = production.meta?.githubCommitSha;
  return typeof sha === "string" && SHA.test(sha)
    ? { kind: "deployed", commit: sha }
    : { kind: "unknown-commit" };
}

export type Fetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<Response>;
export type Git = (args: readonly string[]) => number;

export interface ReleaseGuardDeps {
  environment: Readonly<Record<string, string | undefined>>;
  readEvent: (path: string) => unknown;
  fetch: Fetch;
  git: Git;
  setOutput: (name: string, value: string) => void;
  log: Log;
}

export function defaultReleaseGuardDeps(): ReleaseGuardDeps {
  const environment = process.env;
  return {
    environment,
    readEvent: (path) => JSON.parse(readFileSync(path, "utf8")) as unknown,
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }),
    git: (args) => spawnSync("git", [...args], { stdio: "ignore" }).status ?? 1,
    setOutput: (name, value) => {
      if (environment.GITHUB_OUTPUT)
        appendFileSync(environment.GITHUB_OUTPUT, `${name}=${value}\n`);
    },
    log: (line) => console.log(line),
  };
}

class GuardStop extends Error {}

async function getJson(deps: ReleaseGuardDeps, url: string, token: string): Promise<unknown> {
  const response = await deps.fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "hosted-release-guard",
    },
  });
  if (!response.ok) throw new GuardStop(`an API answered ${response.status}`);
  return response.json();
}

async function githubValidated(
  deps: ReleaseGuardDeps,
  commit: string,
  repository: string,
): Promise<Decision> {
  const token = deps.environment.GITHUB_TOKEN ?? "";
  const api = `https://api.github.com/repos/${repository}`;
  const runs = (await getJson(
    deps,
    `${api}/actions/workflows/ci.yml/runs?head_sha=${commit}&event=push&branch=main&per_page=20`,
    token,
  )) as { workflow_runs?: CiRun[] };
  const pulls = (await getJson(deps, `${api}/commits/${commit}/pulls`, token)) as MergedPull[];
  const checksByHead = new Map<string, CheckRun[]>();
  const merged = (Array.isArray(pulls) ? pulls : []).find(
    (pull) => pull.merge_commit_sha === commit && SHA.test(pull.head?.sha ?? ""),
  );
  const trees = new Map<string, string>();
  if (merged) {
    for (const sha of [commit, merged.head!.sha!]) {
      const found = (await getJson(deps, `${api}/git/commits/${sha}`, token)) as {
        tree?: { sha?: string };
      };
      if (found.tree?.sha) trees.set(sha, found.tree.sha);
    }
    const checks = (await getJson(
      deps,
      `${api}/commits/${merged.head!.sha}/check-runs?check_name=${VALIDATE_CHECK}&per_page=20`,
      token,
    )) as { check_runs?: CheckRun[] };
    checksByHead.set(merged.head!.sha!, checks.check_runs ?? []);
  }
  return decideValidated({
    commit,
    repository,
    ciRuns: runs.workflow_runs ?? [],
    pulls: Array.isArray(pulls) ? pulls : [],
    validateChecks: (head) => checksByHead.get(head) ?? [],
    treeOf: (sha) => trees.get(sha),
  });
}

async function vercelProduction(deps: ReleaseGuardDeps): Promise<Production> {
  const project = deps.environment.VERCEL_PROJECT_ID ?? "";
  const owner = deps.environment.VERCEL_ORG_ID ?? "";
  const token = deps.environment.VERCEL_TOKEN ?? "";
  if (!project || !token) throw new GuardStop("VERCEL_PROJECT_ID or VERCEL_TOKEN is missing");
  // A personal (Hobby) account has no team id; a team id starts with team_.
  const team = owner.startsWith("team_") ? `?teamId=${encodeURIComponent(owner)}` : "";
  return readProduction(
    await getJson(
      deps,
      `https://api.vercel.com/v9/projects/${encodeURIComponent(project)}${team}`,
      token,
    ),
  );
}

function finish(deps: ReleaseGuardDeps, decision: Decision, phase: string): number {
  if (decision.kind === "go") {
    deps.setOutput("release", "true");
    deps.setOutput("commit", decision.commit);
    deps.log(`release_guard phase=${phase} result=pass commit=${decision.commit}`);
    return 0;
  }
  deps.setOutput("release", "false");
  deps.log(`release_guard phase=${phase} result=${decision.kind}: ${decision.reason}`);
  return decision.kind === "skip" ? 0 : 1;
}

export async function main(
  argv: readonly string[],
  deps: ReleaseGuardDeps = defaultReleaseGuardDeps(),
): Promise<number> {
  const { flags } = parseArguments(argv);
  const phase = flags.get("phase");
  if (phase !== "trigger" && phase !== "release") {
    deps.log("release_guard result=refuse: --phase must be trigger or release");
    return 1;
  }
  const environment = deps.environment;
  try {
    if (phase === "trigger") {
      const disabled = decideEnabled(environment.HOSTED_RELEASE_ENABLED);
      if (disabled) return finish(deps, disabled, phase);
      const event = (
        environment.GITHUB_EVENT_PATH ? deps.readEvent(environment.GITHUB_EVENT_PATH) : {}
      ) as { workflow_run?: WorkflowRun };
      const repository = environment.GITHUB_REPOSITORY ?? "";
      const trigger = decideTrigger({
        eventName: environment.GITHUB_EVENT_NAME ?? "",
        repository,
        ref: environment.GITHUB_REF ?? "",
        sha: environment.GITHUB_SHA ?? "",
        workflowRun: event.workflow_run,
      });
      if (trigger.kind !== "go") return finish(deps, trigger, phase);
      return finish(deps, await githubValidated(deps, trigger.commit, repository), phase);
    }

    const commit = flags.get("commit");
    if (typeof commit !== "string" || !SHA.test(commit)) {
      return finish(deps, { kind: "refuse", reason: "--commit must be a full commit id" }, phase);
    }
    const reachable = decideReachable(
      commit,
      deps.git(["merge-base", "--is-ancestor", commit, "origin/main"]),
    );
    if (reachable.kind !== "go") return finish(deps, reachable, phase);
    const production = await vercelProduction(deps);
    return finish(
      deps,
      decideNotOlder(
        commit,
        production,
        (older, newer) => deps.git(["merge-base", "--is-ancestor", older, newer]) === 0,
      ),
      phase,
    );
  } catch (error) {
    // Only the guard's own short reasons are shown; anything else could carry server text.
    const reason = error instanceof GuardStop ? error.message : "an unexpected error";
    return finish(deps, { kind: "refuse", reason: `could not check (${reason})` }, phase);
  }
}

await runAsCommand(import.meta, () => main(process.argv.slice(2)));
