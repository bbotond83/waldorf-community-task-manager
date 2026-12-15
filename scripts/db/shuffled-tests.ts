import { spawn } from "node:child_process";
import { type Log, parseArguments, runAsCommand } from "./common.ts";

/**
 * Runs the database test files once in a random order, one file after the other (NFR3.4: the tests
 * do not depend on each other or on run order). The seed is printed so a failing order can be
 * replayed with `--seed <number>`.
 */
export const DATABASE_TEST_FILES = [
  "tests/database/migrations.test.ts",
  "tests/database/audit.test.ts",
  "tests/database/audit-denied-limit.test.ts",
  "tests/database/idempotency.test.ts",
  "tests/database/holds.test.ts",
  "tests/database/worker.test.ts",
  "tests/database/identity-schema.test.ts",
  "tests/database/identity-session.test.ts",
  "tests/database/identity-lockout.test.ts",
  "tests/database/identity-invitation.test.ts",
  "tests/database/identity-grants.test.ts",
  "tests/database/identity-probe.test.ts",
  "tests/database/identity-housekeeping.test.ts",
  "tests/database/identity-catalogue.test.ts",
  "tests/database/identity-operator.test.ts",
  "tests/database/identity-server.test.ts",
  "tests/database/identity-config.test.ts",
  "tests/database/identity-password-rule.test.ts",
  "tests/database/identity-email-change.test.ts",
  "tests/database/platform-readiness.test.ts",
  "tests/database/first-organization.test.ts",
  "tests/database/directory-schema.test.ts",
  "tests/database/directory-functions.test.ts",
  "tests/database/directory-profile.test.ts",
  "tests/database/directory-records.test.ts",
  "tests/database/coordination-schema.test.ts",
  "tests/database/coordination-functions.test.ts",
  "tests/database/kernel-signup.test.ts",
  "tests/database/kernel-race.test.ts",
  "tests/database/swaps-propose-answer.test.ts",
  "tests/database/swaps-admin.test.ts",
  "tests/database/swaps-rota.test.ts",
  "tests/database/swaps-races.test.ts",
  "tests/database/swaps-picks.test.ts",
  "tests/database/swaps-for-later-units.test.ts",
  "tests/database/swaps-timing.test.ts",
  "tests/database/kernel-family.test.ts",
  "tests/database/directory-link.test.ts",
  "tests/database/schedule.test.ts",
  "tests/database/lifecycle.test.ts",
  "tests/database/placeholder-drop.test.ts",
  "tests/database/directory-timing.test.ts",
  "tests/database/data-adapters.test.ts",
  "tests/database/community-structure.test.ts",
  "tests/database/community-roles.test.ts",
  "tests/database/community-duties.test.ts",
  "tests/database/rota-calendar.test.ts",
  "tests/database/rota-plan.test.ts",
  "tests/database/rota-migration.test.ts",
  "tests/database/rota-standing.test.ts",
  "tests/database/rota-draft-grid.test.ts",
  "tests/database/rota-four-plan.test.ts",
  "tests/database/rota-full-migration.test.ts",
  "tests/database/weekend-picks.test.ts",
  "tests/database/weekend-picks-races.test.ts",
  "tests/database/weekend-pick-first-races.test.ts",
  "tests/database/rota-checks.test.ts",
  "tests/database/rota-contracts.test.ts",
  "tests/database/working-groups.test.ts",
  "tests/database/working-groups-races.test.ts",
  "tests/database/events-core.test.ts",
  "tests/database/events-notices-roles.test.ts",
  "tests/database/events-for-later-units.test.ts",
  "tests/database/events-signups.test.ts",
  "tests/database/events-signups-races.test.ts",
  "tests/database/events-removal.test.ts",
  "tests/database/events-migration.test.ts",
  "tests/database/events-list-signups.test.ts",
  "tests/database/events-timing.test.ts",
  "tests/database/library-core.test.ts",
  "tests/database/library-books.test.ts",
  "tests/database/library-loans.test.ts",
  "tests/database/library-races.test.ts",
  "tests/database/library-for-later-units.test.ts",
  "tests/database/library-adapter.test.ts",
  "tests/database/library-timing.test.ts",
  "tests/database/recurring-core.test.ts",
  "tests/database/recurring-commands.test.ts",
  "tests/database/recurring-occurrences.test.ts",
  "tests/database/recurring-timing.test.ts",
  "tests/database/recurring-check.test.ts",
  "tests/database/recurring-for-later-units.test.ts",
  "tests/database/checklist-templates.test.ts",
  "tests/database/checklist-starting-templates.test.ts",
  "tests/database/checklist-copy-read.test.ts",
  "tests/database/checklist-edit.test.ts",
  "tests/database/checklist-claims.test.ts",
  "tests/database/checklist-claims-races.test.ts",
  "tests/database/checklist-event-races.test.ts",
  "tests/database/checklist-checks.test.ts",
  "tests/database/checklist-for-later-units.test.ts",
  "tests/database/checklist-removal.test.ts",
  "tests/database/checklist-migration.test.ts",
  "tests/database/checklist-timing.test.ts",
  "tests/database/checklist-clock-change.test.ts",
  "tests/database/checklist-limit-guard.test.ts",
  "tests/database/notes-privacy.test.ts",
  "tests/database/coordinator-rule.test.ts",
  "tests/database/animal-calendar-slots.test.ts",
  "tests/database/animal-table-rights.test.ts",
  "tests/database/animal-sign-up-give-up.test.ts",
  "tests/database/animal-slot-races.test.ts",
  "tests/database/animal-fair-share.test.ts",
  "tests/database/animal-checks.test.ts",
  "tests/database/info-sections.test.ts",
  "tests/database/info-links-duty-card.test.ts",
  "tests/database/animal-migration.test.ts",
  "tests/database/animal-timing.test.ts",
  "tests/database/animal-care-clock-change.test.ts",
  "tests/database/animal-year-pick.test.ts",
  "tests/database/task-event-link-retired.test.ts",
  "tests/database/todo-tasks.test.ts",
  "tests/database/todo-claims.test.ts",
  "tests/database/todo-races.test.ts",
  "tests/database/todo-pull.test.ts",
  "tests/database/todo-reads.test.ts",
  "tests/database/todo-checks.test.ts",
  "tests/database/todo-for-later-units.test.ts",
  "tests/database/todo-removal.test.ts",
  "tests/database/todo-migration.test.ts",
  "tests/database/removal-commands.test.ts",
  "tests/database/removal-duties.test.ts",
  "tests/database/removal-texts.test.ts",
  "tests/database/removal-races.test.ts",
  "tests/database/removal-same-moment.test.ts",
  "tests/database/removal-reads.test.ts",
  "tests/database/removal-lifecycle.test.ts",
  "tests/database/removal-named-locks.test.ts",
  "tests/database/removal-complete-sets.test.ts",
  "tests/database/removal-lock-order.test.ts",
  "tests/database/migration-load-family.test.ts",
  "tests/database/migration-load-todo.test.ts",
  "tests/database/migration-find-parent-run.test.ts",
  "tests/database/migration-load-book.test.ts",
  "tests/database/migration-library-ownerless.test.ts",
  "tests/database/migration-run.test.ts",
  "tests/database/migration-load-timing.test.ts",
  "tests/database/family-fingerprint-block.test.ts",
  "tests/database/sign-in-erasure.test.ts",
  "tests/database/restore-reinvite.test.ts",
  "tests/database/load-and-sign-in-flows.test.ts",
  "tests/database/lifecycle-outcome.test.ts",
  "tests/database/lifecycle-small-leaks.test.ts",
  "tests/database/qa36-signup-state.test.ts",
  "tests/database/qa36-restore-window.test.ts",
  "tests/database/notifications-schema.test.ts",
  "tests/database/notifications-functions.test.ts",
  "tests/database/notifications-handoff.test.ts",
  "tests/database/notifications-locks.test.ts",
  "tests/database/notifications-timing.test.ts",
  "tests/database/notifications-adapters.test.ts",
  "tests/database/notices-send.test.ts",
  "tests/database/notices-delivery.test.ts",
  "tests/database/notices-run.test.ts",
  "tests/database/notices-failures.test.ts",
  "tests/database/notices-mail-catcher.test.ts",
  "tests/database/notices-migration.test.ts",
  "tests/database/qa36-duty-notices.test.ts",
  "tests/database/audit-purge.test.ts",
  "tests/database/seed.test.ts",
  "tests/database/reset.test.ts",
  "tests/database/seed-timing.test.ts",
] as const;

/** A small seeded generator (mulberry32), so a printed seed reproduces the order. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], seed: number): T[] {
  const random = seededRandom(seed);
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

export interface ShuffleDeps {
  runTestFile: (file: string) => Promise<number>;
  log: Log;
  newSeed: () => number;
}

export function defaultShuffleDeps(): ShuffleDeps {
  return {
    runTestFile: (file) =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, ["--experimental-strip-types", "--test", file], {
          stdio: "inherit",
        });
        child.on("error", () => resolve(1));
        child.on("close", (status) => resolve(status ?? 1));
      }),
    log: (line) => console.log(line),
    newSeed: () => Math.floor(Math.random() * 2 ** 31),
  };
}

export async function main(
  argv: readonly string[],
  deps: ShuffleDeps = defaultShuffleDeps(),
): Promise<number> {
  const { flags } = parseArguments(argv);
  const requested = Number(flags.get("seed"));
  const seed = Number.isInteger(requested) && flags.has("seed") ? requested : deps.newSeed();
  const order = shuffle(DATABASE_TEST_FILES, seed);
  deps.log(`database tests in random order (replay with --seed ${seed}):`);
  for (const file of order) deps.log(`  ${file}`);
  for (const file of order) {
    const status = await deps.runTestFile(file);
    if (status !== 0) {
      deps.log(`SHUFFLED RUN FAILED step=${file} seed=${seed}`);
      return 1;
    }
  }
  deps.log(`SHUFFLED RUN PASSED files=${order.length} seed=${seed}`);
  return 0;
}

await runAsCommand(import.meta, () => main(process.argv.slice(2)));
