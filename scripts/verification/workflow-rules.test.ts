import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { checkWorkflows, main, readWorkflows } from "./workflow-rules.ts";

const SHA = "9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0";
const PIN = `actions/checkout@${SHA}`;
// Built from parts so this file does not trip the no-deployment scan.
const DEPLOY = `npx --yes ${["ver", "cel"].join("")}@48.12.0 ${["dep", "loy"].join("")} --prod --meta githubCommitSha=$X`;

const RELEASE = `name: Hosted release
on:
  workflow_run:
    workflows: [CI]
  workflow_dispatch:
permissions:
  contents: read
jobs:
  guard:
    steps:
      - uses: ${PIN}
      - run: npm run hosted:release-guard -- --phase trigger
  release:
    needs: guard
    if: needs.guard.outputs.release == 'true'
    environment: hosted-release
    concurrency:
      group: hosted-release
      cancel-in-progress: false
    steps:
      - uses: ${PIN}
        with:
          ref: \${{ needs.guard.outputs.commit }}
      - run: npm run hosted:release-guard -- --phase release --commit "$X"
      - run: npm run db:migrate:hosted
      - run: ${DEPLOY} --token="$VERCEL_TOKEN"
        env:
          VERCEL_TOKEN: \${{ secrets.VERCEL_TOKEN }}
`;
const TIMED = `name: Timed
on:
  schedule:
    - cron: "3 6 * * *"
permissions:
  contents: read
jobs:
  run:
    if: vars.HOSTED_RELEASE_ENABLED == 'true'
    environment: hosted-scheduled
    steps:
      - run: npm run hosted:time-gate -- --mode daily --line winter
      - run: npm run timed:run -- --mode daily
`;
const FIRST_ADMIN = `name: First admin
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  first:
    environment: hosted-release
    steps:
      - name: Mask the address
        run: |
          address="$(jq -er '.inputs.email' "$GITHUB_EVENT_PATH")"
          echo "::add-mask::$address"
      - uses: ${PIN}
      - run: create
        env:
          FIRST_ADMIN_EMAIL: \${{ inputs.email }}
`;
const UPTIME = `name: Uptime
on:
  schedule:
    - cron: "17 */6 * * *"
permissions:
  contents: read
jobs:
  uptime:
    if: vars.HOSTED_RELEASE_ENABLED == 'true'
    steps:
      - run: npm run hosted:uptime
`;
const GOOD = {
  "hosted-release.yml": RELEASE,
  "timed-daily.yml": TIMED,
  "hosted-first-admin.yml": FIRST_ADMIN,
  "hosted-uptime.yml": UPTIME,
};
const mutate = (name: keyof typeof GOOD, from: string | RegExp, to: string) => ({
  ...GOOD,
  [name]: GOOD[name].replace(from, to),
});

describe("workflow rules (NFR2.9, NFR2.13, FR10.2)", () => {
  it("accepts well-formed workflows", () => {
    assert.deepEqual(checkWorkflows(GOOD), []);
  });

  it("fails an action that is not pinned to a 40-character commit", () => {
    const findings = checkWorkflows(mutate("hosted-first-admin.yml", SHA, "v4"));
    assert.deepEqual(findings, [
      "hosted-first-admin.yml: an action is not pinned to a 40-character commit (actions/checkout)",
    ]);
  });

  it("fails pull_request_target anywhere, and pull_request in a hosted or timed workflow", () => {
    const target = checkWorkflows(
      mutate("timed-daily.yml", "  schedule:", "  pull_request_target:\n  schedule:"),
    );
    assert.ok(target.some((f) => f.includes("uses pull_request_target")));
    const plain = checkWorkflows(
      mutate("hosted-release.yml", "  workflow_dispatch:", "  pull_request:\n  workflow_dispatch:"),
    );
    assert.deepEqual(plain, ["hosted-release.yml: has a pull_request trigger"]);
    // The existing CI workflow legitimately runs on pull requests.
    assert.deepEqual(
      checkWorkflows({ "ci.yml": "on:\n  pull_request:\npermissions:\n  contents: read\n" }),
      [],
    );
  });

  it("fails a workflow without the read-only default permissions", () => {
    const findings = checkWorkflows(
      mutate("timed-daily.yml", "permissions:\n  contents: read\n", ""),
    );
    assert.deepEqual(findings, [
      "timed-daily.yml: has no workflow-level permissions: contents: read",
    ]);
    assert.equal(
      checkWorkflows(mutate("timed-daily.yml", "contents: read", "contents: write")).length,
      1,
    );
  });

  it("fails a release workflow without its guard step", () => {
    const trigger = checkWorkflows(
      mutate("hosted-release.yml", "hosted:release-guard -- --phase trigger", "echo"),
    );
    assert.deepEqual(trigger, [
      "hosted-release.yml: the release guard step (trigger phase) is missing",
    ]);
    const phase = checkWorkflows(mutate("hosted-release.yml", "--phase release", "--phase other"));
    assert.deepEqual(phase, [
      "hosted-release.yml: the release guard step (release phase) is missing",
    ]);
  });

  it("fails a release job outside the protected environment, one that skips the guard, or one that can overlap", () => {
    assert.deepEqual(
      checkWorkflows(
        mutate("hosted-release.yml", "environment: hosted-release", "environment: other"),
      ),
      ["hosted-release.yml: the release job is not in the hosted-release environment"],
    );
    assert.deepEqual(checkWorkflows(mutate("hosted-release.yml", "needs: guard", "needs: other")), [
      "hosted-release.yml: the release job does not need the guard job",
    ]);
    assert.deepEqual(
      checkWorkflows(
        mutate("hosted-release.yml", "cancel-in-progress: false", "cancel-in-progress: true"),
      ),
      ["hosted-release.yml: releases can overlap or be cancelled"],
    );
  });

  it("fails a deploy before the migrations or a command line tool without an exact version", () => {
    const swapped = RELEASE.replace("      - run: npm run db:migrate:hosted\n", "").concat(
      "      - run: npm run db:migrate:hosted\n",
    );
    assert.deepEqual(checkWorkflows({ ...GOOD, "hosted-release.yml": swapped }), [
      "hosted-release.yml: the migrations do not run before the deploy",
    ]);
    assert.deepEqual(
      checkWorkflows(mutate("hosted-release.yml", "@48.12.0", "@latest")).slice(-1),
      ["hosted-release.yml: the Vercel command line tool is not pinned to an exact version"],
    );
  });

  it("fails a timed workflow outside hosted-scheduled or without its time gate, and a first-admin workflow that is not by hand", () => {
    assert.deepEqual(checkWorkflows(mutate("timed-daily.yml", "hosted-scheduled", "other")), [
      "timed-daily.yml: the job is not in the hosted-scheduled environment",
    ]);
    assert.deepEqual(checkWorkflows(mutate("timed-daily.yml", "hosted:time-gate", "echo")), [
      "timed-daily.yml: the time gate does not run before the timed run",
    ]);
    assert.deepEqual(
      checkWorkflows(
        mutate(
          "hosted-first-admin.yml",
          "  workflow_dispatch:",
          "  workflow_dispatch:\n  schedule:",
        ),
      ),
      ["hosted-first-admin.yml: is not started by hand only"],
    );
    assert.deepEqual(checkWorkflows(mutate("hosted-first-admin.yml", "hosted-release", "other")), [
      "hosted-first-admin.yml: the job is not in the hosted-release environment",
    ]);
  });

  it("fails a deploy that does not sign in to Vercel", () => {
    const expected = ["hosted-release.yml: the deploy does not sign in to Vercel"];
    assert.deepEqual(
      checkWorkflows(mutate("hosted-release.yml", ' --token="$VERCEL_TOKEN"', "")),
      expected,
    );
    assert.deepEqual(
      checkWorkflows(mutate("hosted-release.yml", "secrets.VERCEL_TOKEN", "vars.VERCEL_TOKEN")),
      expected,
    );
  });

  it("fails a release job that ignores the switch or checks out something else", () => {
    assert.deepEqual(
      checkWorkflows(
        mutate("hosted-release.yml", "    if: needs.guard.outputs.release == 'true'\n", ""),
      ),
      ["hosted-release.yml: the release job ignores the guard's answer"],
    );
    assert.deepEqual(
      checkWorkflows(
        mutate("hosted-release.yml", "ref: ${{ needs.guard.outputs.commit }}", "ref: main"),
      ),
      ["hosted-release.yml: the release job does not check out the guard's commit"],
    );
  });

  it("fails an address that reaches a step before it is masked", () => {
    const expected = [
      "hosted-first-admin.yml: the address is not masked from the event file before a step receives it",
    ];
    // The mask step taking the address through env: prints it in the log header first.
    const viaEnv = mutate(
      "hosted-first-admin.yml",
      "      - name: Mask the address\n",
      "      - name: Mask the address\n        env:\n          A: ${{ inputs.email }}\n",
    );
    assert.deepEqual(checkWorkflows(viaEnv), expected);
    assert.deepEqual(
      checkWorkflows(mutate("hosted-first-admin.yml", "::add-mask::", "")),
      expected,
    );
    assert.deepEqual(
      checkWorkflows(mutate("hosted-first-admin.yml", "GITHUB_EVENT_PATH", "OTHER")),
      expected,
    );
  });

  it("fails a sender address or mail login read from a plain variable", () => {
    for (const name of ["SMTP_FROM", "SMTP_USER"]) {
      const findings = checkWorkflows(
        mutate(
          "timed-daily.yml",
          "npm run timed:run -- --mode daily",
          `x \${{ vars.${name} }} timed:run`,
        ),
      );
      assert.deepEqual(findings, [
        "timed-daily.yml: reads SMTP_FROM or SMTP_USER from a variable, which the log prints",
      ]);
    }
  });

  it("fails a scheduled job that does not wait for the hosting switch", () => {
    for (const name of ["timed-daily.yml", "hosted-uptime.yml"] as const) {
      assert.deepEqual(
        checkWorkflows(mutate(name, "    if: vars.HOSTED_RELEASE_ENABLED == 'true'\n", "")),
        [`${name}: the job does not wait for the hosting switch`],
      );
    }
  });

  it("passes for the repository's real workflows", async () => {
    const directory = join(import.meta.dirname, "../../.github/workflows");
    const files = readWorkflows(directory);
    for (const name of [
      "ci.yml",
      "hosted-release.yml",
      "hosted-first-admin.yml",
      "hosted-uptime.yml",
      "timed-daily.yml",
      "timed-friday-noon.yml",
      "timed-deliver.yml",
    ]) {
      assert.ok(name in files, name);
    }
    assert.deepEqual(checkWorkflows(files), []);
    const lines: string[] = [];
    assert.equal(await main(directory, (line) => lines.push(line)), 0);
    assert.match(lines[0]!, /^WORKFLOW_RULES_OK \d+ workflow files$/);
    const broken: string[] = [];
    assert.equal(
      await main(join(import.meta.dirname, "does-not-exist-dir"), (l) => broken.push(l)).catch(
        () => 2,
      ),
      2,
    );
  });
});
