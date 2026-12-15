import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runAsCommand } from "../db/common.ts";

/**
 * Rules every workflow file has to meet (free hosting, NFR2.9, NFR2.13, FR10.2; security-design "GitHub environments
 * and workflows"). The files are read as text, so no YAML library is needed. A rule that fails names the file and the
 * rule, never a value.
 *
 * Every workflow: each action pinned to a 40-character commit, no `pull_request_target`, the workflow-level default
 * `permissions: contents: read`, and the sender address and mail login never read from plain variables (GitHub prints
 * variables in the public log; secrets are masked).
 * Hosted and timed workflows (file names start `hosted-` or `timed-`): also no `pull_request` trigger.
 * `hosted-release.yml`: the guard runs in both phases, the release job needs the guard and sits in the protected
 * `hosted-release` environment, releases never overlap or cancel, the deploy comes after the migrations, and the Vercel
 * command line tool is pinned to an exact version and signs in with `--token`; the release job runs only when the
 * guard says so and checks out the guard's commit.
 * `hosted-first-admin.yml`: protected `hosted-release` environment, started by hand only, and the address is masked
 * (read from the event file) before any step receives it.
 * `timed-*.yml` and `hosted-uptime.yml`: the job runs only when the hosting switch is on.
 * `timed-*.yml`: the `hosted-scheduled` environment and the Budapest time gate before the run.
 */
export type WorkflowFiles = Readonly<Record<string, string>>;

const PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;

function section(text: string, from: string, to?: string): string {
  const start = text.indexOf(from);
  if (start < 0) return "";
  const end = to ? text.indexOf(to, start + from.length) : -1;
  return text.slice(start, end < 0 ? undefined : end);
}

export function checkWorkflows(files: WorkflowFiles): string[] {
  const findings: string[] = [];
  const fail = (file: string, rule: string) => findings.push(`${file}: ${rule}`);
  for (const [file, text] of Object.entries(files)) {
    for (const match of text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
      const reference = match[1]!;
      if (reference.startsWith("./")) continue;
      if (!PINNED.test(reference))
        fail(file, `an action is not pinned to a 40-character commit (${reference.split("@")[0]})`);
    }
    if (/pull_request_target/.test(text)) fail(file, "uses pull_request_target");
    if (/vars\.SMTP_(?:FROM|USER)\b/.test(text))
      fail(file, "reads SMTP_FROM or SMTP_USER from a variable, which the log prints");
    if (!/^permissions:\n {2}contents: read$/m.test(text))
      fail(file, "has no workflow-level permissions: contents: read");

    const name = file.split("/").pop() ?? file;
    const triggers = section(text, "\non:\n", "\npermissions:");
    if (
      (name.startsWith("hosted-") || name.startsWith("timed-")) &&
      /^ {2}pull_request:/m.test(triggers)
    )
      fail(file, "has a pull_request trigger");

    if (name === "hosted-release.yml") {
      if (!text.includes("hosted:release-guard -- --phase trigger"))
        fail(file, "the release guard step (trigger phase) is missing");
      if (!text.includes("hosted:release-guard -- --phase release"))
        fail(file, "the release guard step (release phase) is missing");
      const release = section(text, "\n  release:\n");
      if (!/^ {4}environment: hosted-release$/m.test(release))
        fail(file, "the release job is not in the hosted-release environment");
      if (!/^ {4}needs: guard$/m.test(release))
        fail(file, "the release job does not need the guard job");
      if (!/group: hosted-release\n\s+cancel-in-progress: false/.test(release))
        fail(file, "releases can overlap or be cancelled");
      const migrate = release.indexOf("db:migrate:hosted\n");
      const deploy = release.search(/vercel@\S+ deploy/);
      if (migrate < 0 || deploy < 0 || migrate > deploy)
        fail(file, "the migrations do not run before the deploy");
      if (!/vercel@\d+\.\d+\.\d+ /.test(release))
        fail(file, "the Vercel command line tool is not pinned to an exact version");
      const step = release.split(/^ {6}- /m).find((part) => /vercel@\S+ deploy/.test(part)) ?? "";
      if (
        !/vercel@\S+ deploy [^\n]*--token="\$VERCEL_TOKEN"/.test(step) ||
        !/VERCEL_TOKEN: \$\{\{ secrets\.VERCEL_TOKEN \}\}/.test(step)
      )
        fail(file, "the deploy does not sign in to Vercel");
      if (!/^ {4}if: needs\.guard\.outputs\.release == 'true'$/m.test(release))
        fail(file, "the release job ignores the guard's answer");
      if (!/^ {10}ref: \$\{\{ needs\.guard\.outputs\.commit \}\}$/m.test(release))
        fail(file, "the release job does not check out the guard's commit");
    }
    if (name === "hosted-first-admin.yml") {
      if (!/^ {4}environment: hosted-release$/m.test(text))
        fail(file, "the job is not in the hosted-release environment");
      if (
        !/^ {2}workflow_dispatch:/m.test(triggers) ||
        /^ {2}(?:schedule|push|workflow_run):/m.test(triggers)
      )
        fail(file, "is not started by hand only");
      const jobs = section(text, "\njobs:\n");
      const mask = jobs.indexOf("::add-mask::");
      const use = jobs.indexOf("inputs.email }}");
      if (
        mask < 0 ||
        !jobs.slice(0, mask).includes("GITHUB_EVENT_PATH") ||
        (use >= 0 && use < mask)
      )
        fail(file, "the address is not masked from the event file before a step receives it");
    }
    if (
      (name.startsWith("timed-") || name === "hosted-uptime.yml") &&
      !/^ {4}if: vars\.HOSTED_RELEASE_ENABLED == 'true'$/m.test(text)
    )
      fail(file, "the job does not wait for the hosting switch");
    if (name.startsWith("timed-")) {
      if (!/^ {4}environment: hosted-scheduled$/m.test(text))
        fail(file, "the job is not in the hosted-scheduled environment");
      const gate = text.indexOf("hosted:time-gate");
      const run = text.indexOf("timed:run");
      if (gate < 0 || run < 0 || gate > run)
        fail(file, "the time gate does not run before the timed run");
    }
  }
  return findings;
}

export function readWorkflows(directory: string): WorkflowFiles {
  return Object.fromEntries(
    readdirSync(directory)
      .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
      .sort()
      .map((file) => [file, readFileSync(join(directory, file), "utf8")]),
  );
}

export async function main(
  directory = join(process.cwd(), ".github/workflows"),
  log: (line: string) => void = (line) => console.log(line),
): Promise<number> {
  const files = readWorkflows(directory);
  const findings = checkWorkflows(files);
  for (const finding of findings) log(`WORKFLOW_RULE_BROKEN ${finding}`);
  if (findings.length === 0) log(`WORKFLOW_RULES_OK ${Object.keys(files).length} workflow files`);
  return findings.length > 0 ? 1 : 0;
}

await runAsCommand(import.meta, () => main());
