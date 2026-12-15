import { describe, expect, it } from "vitest";
import {
  classifySource,
  discoverProduction,
  validateProductionCoverage,
} from "./support/production-inventory";

const runtime = classifySource("src/example.ts", "export function example() { return 1; }");
const counter = { s: { "0": 0 }, f: { "0": 0 }, b: { "0": [0, 0] } };
describe("honest executable denominator", () => {
  it("includes runtime initialization and does not credit zero-hit branches", () => {
    expect(classifySource("init.ts", "const value = initialize();").classification).toBe("runtime");
    const report = validateProductionCoverage({ "src/example.ts": counter }, [runtime]);
    expect(report.measured).toBe(1);
    expect(counter.b["0"]).toEqual([0, 0]);
  });
  it("rejects missing and empty executable entries", () => {
    expect(() => validateProductionCoverage({ other: counter }, [runtime])).toThrow("Unmeasured");
    expect(() =>
      validateProductionCoverage({ "src/example.ts": { s: {}, f: {}, b: {} } }, [runtime]),
    ).toThrow("Unmeasured");
  });
  it("rejects malformed and negative counters", () => {
    expect(() => validateProductionCoverage(null, [runtime])).toThrow("Malformed");
    expect(() => validateProductionCoverage({}, [runtime])).toThrow("Empty");
    expect(() =>
      validateProductionCoverage({ "src/example.ts": { ...counter, s: { "0": -1 } } }, [runtime]),
    ).toThrow("Invalid");
    expect(() => validateProductionCoverage({ "src/example.ts": { s: {} } }, [runtime])).toThrow(
      "Malformed",
    );
  });
  it("allows proven type-only files while accounting for imported initialization", () => {
    expect(
      classifySource("default.ts", 'import Default, { type T } from "./example.ts";')
        .classification,
    ).toBe("linkage-only");
    expect(classifySource("empty.ts", 'import {} from "./example.ts";').classification).toBe(
      "linkage-only",
    );
    expect(classifySource("only.ts", 'import { type T } from "./example.ts";').classification).toBe(
      "type-only",
    );
    const types = classifySource(
      "src/types.ts",
      "export interface Model { id: string }; export type Id = string;",
    );
    expect(types.classification).toBe("type-only");
    expect(
      validateProductionCoverage({ "src/example.ts": counter }, [runtime, types]).candidates,
    ).toBe(2);
    const linkage = classifySource("src/index.ts", 'export { example } from "./example.ts";');
    expect(linkage.dependencies).toEqual(["./example.ts"]);
    expect(() => validateProductionCoverage({ other: counter }, [runtime, linkage])).toThrow(
      "Unmeasured",
    );
    expect(() => validateProductionCoverage({ other: counter }, [linkage])).toThrow("Unaccounted");
  });
  it("normalizes absolute and relative source paths", () => {
    for (const malformed of [
      { s: [], f: {}, b: {} },
      { s: null, f: {}, b: {} },
      { s: {}, f: {}, b: { "0": 0 } },
      { s: { "0": [] }, f: {}, b: {} },
    ])
      expect(() => validateProductionCoverage({ "src/example.ts": malformed }, [runtime])).toThrow(
        "Malformed",
      );
    expect(
      validateProductionCoverage({ [`${process.cwd()}/src/example.ts`]: counter }, [runtime])
        .measured,
    ).toBe(1);
    expect(validateProductionCoverage({ "./src/example.ts": counter }, [runtime]).measured).toBe(1);
  });
  it("U2 teacher inventory discovers all application/scripts and separates tests/declarations", () => {
    const inventory = discoverProduction();
    expect(inventory.some((entry) => entry.path === "scripts/validate-runtime-config.ts")).toBe(
      true,
    );
    expect(inventory.some((entry) => entry.path === "app/page.tsx")).toBe(true);
    expect(
      inventory.some((entry) => entry.path.includes(".test.") || entry.path.endsWith(".d.ts")),
    ).toBe(false);
    // 164 earlier files plus the 13 production files U1 adds (scripts/db, src/runtime/database, scan-core),
    // plus the 31 U2 adds: 13 under app/ (the four screens, their actions and the sign-out control),
    // 16 under src/identity and the operator command with its terminal (scripts/db), plus src/identity/refresh.ts
    // (the request refresh, review follow-up), plus the 20 U3 adds so far: the 15 database adapter files under
    // src/data, admin-payloads.ts and shell-profile.ts, access.ts and services.ts under src/runtime/production,
    // and app/_identity/production-request.ts, plus the 11 the screen changes add (step 28): the incoming
    // swaps page and its board, the fresh-key helper, the sign-out shell action and the production home,
    // the record and task field sets with their payload reader and lookups, and budapest-time.ts; minus the
    // 13 production files of the four replaced modules that step 31 deletes (src/directory 4,
    // src/coordination 4, src/parent-experience 3, src/privacy-audit 2), plus the one file of the repair
    // pass (src/admin-advanced/interim-port.ts, the empty-state port for the operations that stay with U4),
    // plus the 3 files U4's skeleton adds under src/import-parser (limits, template, index), plus the 7 the
    // parser and adapter steps add: types, zip, workbook and server under src/import-parser, imports.ts and
    // notifications.ts under src/data, and import-upload.ts under src/application; minus the 7 production files
    // of the two modules step 26 deletes (src/notifications 4, src/import-migration 3), plus the one file that
    // keeps the synthetic archive presentation's sheet table (src/admin-experience/legacy-destinations.ts), plus
    // the one file of the import screen (app/admin/_lib/import-messages.ts, the Hungarian import messages).
    // U5 then adds the 9 files of the local seed (scripts/db local-guard, seed, reset, seed-support and the five
    // files under scripts/db/seed) and 3 moved or new application files (navigation.ts, tracking-model.ts and
    // notification-context.ts), and removes the 25 production files of the synthetic mode: the five synthetic
    // modules (13), src/runtime synthetic (3), session (1), ProfileSelector (1) and security/origin (1), app/belepes
    // (3), app/api/synthetic (2) and the synthetic invitation forms (1): 233 + 9 + 3 - 25 = 220. Step 22 then removes
    // the 3 files of src/admin-experience (the archive presentation no screen used, with the sheet table kept above) and
    // src/application/session-facade.ts, which nothing used after the profile switch went: 220 - 4. The quiet stage of the
    // 2000-row import timing test then adds scripts/db/import-timing-stage.ts: 216 + 1. The shared exit block of
    // the "Nincs jogosultság" screens (app/_identity/AccessStateExit.tsx) adds one more: 217 + 1. The Ovis tábla work's
    // U1 then removes the import (screen, actions, parser, adapters and timing stage: 14 production files) and adds the
    // working-group list (src/runtime/WorkingGroupList.tsx, src/application/working-group-facade.ts,
    // src/data/working-groups.ts and the three pages): 218 - 14 + 6. U2 adds the rota facade
    // (src/application/rota-facade.ts) and the rota data adapter (src/data/rota.ts): 210 + 2; the screens then add eleven: the four pages and the duty card page, the shared
    // overview and card component, the action file with its state mapper, the year switcher, the facade resolver and
    // the Hungarian wording module: 212 + 11. The review fixes add the super admin's duty card page: 223 + 1. U3 adds the account changes of the sign-in
    // module (src/identity/account-changes.ts) and the directory adapter (src/data/directory.ts): 224 + 2. The screens then add seventeen: the facade, the search function, the search component and the
    // directory page (4), the three directory pages (3), Fiókom (page, actions, field component, state mapper: 4), the
    // email confirmation page (page, action, form: 3), and the invitation list, the parent actions and the removal page (3): 226 + 17. U5 adds the scheduled command (scripts/timed-run.ts): 243 + 1; the screen then adds its wording module (src/application/delivery-labels.ts): 244 + 1. U4 adds the three group pages, the shared
    // group page (src/runtime/WorkingGroupDetail.tsx), the parent's join and leave panel, the two action files (parent and admin)
    // and the result mapper they share (app/_lib/working-group-result.ts): 245 + 8. U6 adds the unpicked list of the
    // admin dashboard (app/admin/_components/UnpickedList.tsx) and the weekend picker of the duty card
    // (app/szulo/_components/WeekendPicker.tsx): 253 + 2. U10's event screens then add nineteen: the shared event code
    // (app/_events: person, facade resolver, address check, form fields, result mapper, actions, forms and screens: 8),
    // the wording and scope helpers (src/application/event-format.ts) and the ten pages under esemenyek in the parent,
    // teacher and admin areas (4 + 2 + 4): 257 + 19. U13's library then adds sixteen: the facade, its wording of dates
    // (src/application/library-facade.ts, library-format.ts) and the data adapter (src/data/library.ts: 3), the shared library code
    // (app/_library: person, facade resolver, address check, result mapper, actions, forms and screens: 7) and the six
    // pages under konyvtar in the parent and teacher areas (4 + 2): 276 + 16. The admin area's four library pages
    // (a super admin without a parent record of their own opens the library there): 292 + 4. U7 adds the administrator
    // swap list page (app/admin/cserek/page.tsx): 296 + 1. U9's recurring duties add seven so far: the facade
    // (src/application/recurring-facade.ts), the data adapter (src/data/recurring.ts) and the shared recurring code
    // (app/_recurring: person, facade resolver, form reader, result mapper, actions: 5): 297 + 7. The screens add eleven
    // more: the format helpers (src/application/recurring-format.ts), the forms and screens (app/_recurring: 2) and
    // eight pages (the group page in the parent, teacher and admin areas, my duties, and the new and change forms in the
    // parent and admin areas): 304 + 11. U11 adds the checklist facade (src/application/checklist-facade.ts) and its
    // data adapter (src/data/checklists.ts) so far: 315 + 2.
    // U8 adds the animal-care and information facades, their data adapters and the section-text renderer so far:
    // 335 + 5. The screens add fourteen: the animal-care shared code (app/_animal: facade resolver, result mapper,
    // actions, forms and screens: 5), the information code (app/_info: person, actions, forms, screens and the hash
    // opener: 5) and four pages (the information page and its layout, the parent sign-up page and the admin settings
    // page): 340 + 14.
    // U12 adds the to-do facade (src/application/todo-facade.ts) and its data adapter (src/data/todo.ts) so far:
    // 355 + 2. The screens add twenty-five: the format helpers (src/application/todo-format.ts), the shared to-do code
    // (app/_todo: person, facade resolver, form reader, result mapper, actions, forms and screens: 7) and seventeen
    // pages (parent list, task and My tasks: 3; teacher list and task: 2; admin list, task, new and change: 4; the
    // management page with its two form pages in the parent and admin areas: 6; the pull list in both areas: 2):
    // 357 + 25.
    // U14 adds the removal facade (src/application/removal-facade.ts), its data adapter (src/data/removal.ts) and what
    // the two removal actions share (app/admin/_lib/removal.ts): 383 + 3. The screens add seven: the preview, the form
    // and the result (app/admin/_components: 3), their reads (app/admin/_lib/removal-reads.ts) and three pages (the
    // family's confirmation and the two result pages): 386 + 7.
    // The CI split adds scripts/verification/parts.ts: 393 + 1.
    // U15's file and output layer adds six files under scripts/spreadsheet-load (file-gate, mapping-reader,
    // repeated-keys, report, reporter and tidy): 394 + 6. The reader, the planning and the command add thirteen there
    // (answers, build-fixture, layout, layout-check, loader, main, planner-books, planner-families, planner-todos,
    // runner, source-keys, test-workbook and workbook-reader): 400 + 13.
    // The date-independent tests add the by-hand moved-clock command and its preload (scripts/db): 413 + 2.
    // Data safety U2 adds the family fingerprint module (src/data/family-fingerprint.ts) and the two key commands
    // (scripts/fingerprint-key: create and replace): 415 + 3. Its sign-in erasure adds the erasure runner
    // (src/identity/erasures.ts), its data adapter (src/data/erasures.ts) and what the three actions share
    // (app/admin/_lib/erasures.ts): 418 + 3. Data safety U3 adds the removal-state helper the result pages and the
    // data protection page share (app/admin/_lib/removal-state.ts): 421 + 1.
    // Independent QA adds six executable tooling files under scripts/qa: 422 + 6.
    // The QA-36 screen fixes add the approval urgency rule (src/application/approval-urgency.ts), the urgent mark and
    // the page-level result line of the data protection page (app/admin/_components: 2): 428 + 3.
    // The QA retest fixes add the bounded mail-delivery wait and the queued-mail retirement (scripts/qa: 2) and the
    // schedule paging rule and pager (app/teacher/_lib/paging.ts, SchedulePager.tsx): 431 + 4.
    // The fresh QA seed fix adds the seed-size source (scripts/qa/seed-plan.ts) and the seed data check
    // (scripts/qa/seed-check.ts): 435 + 2.
    // The app-side lockout adds one source file (src/identity/lockout.ts): 437 + 1.
    // Free hosting adds nine source files: the readiness probe (src/runtime/database), the hosted database settings and
    // migration runner (scripts/db: 2), the release guard, time gate, smoke and uptime checks (scripts/hosted: 4), the
    // client-key scan and the workflow rules (scripts/verification: 2): 438 + 9.
    expect(inventory.length).toBe(447);
    for (const path of [
      "src/runtime/AppNav.tsx",
      "scripts/qa/cli.ts",
      "scripts/qa/environment.ts",
      "scripts/qa/evidence.ts",
      "scripts/qa/run-browser.ts",
      "scripts/qa/docker-shim.mjs",
      "scripts/qa/server.mjs",
      "src/runtime/StatusBadge.tsx",
      "src/runtime/FilterClearLink.tsx",
      "app/teacher/_lib/schedule.ts",
      "src/runtime/BackToHomeLink.tsx",
      "src/application/status-labels.ts",
      "src/application/notification-context.ts",
      "src/runtime/navigation.ts",
      "scripts/db/local-guard.ts",
      "scripts/db/seed.ts",
      "scripts/db/reset.ts",
      "scripts/db/seed/data.ts",
      "app/szulo/_components/MarkNotificationRead.tsx",
      "app/szulo/_components/PendingRequestNotice.tsx",
      "app/admin/_components/AdminBackLink.tsx",
      "app/admin/_components/DeveloperDetails.tsx",
    ]) {
      expect(inventory.some((entry) => entry.path === path)).toBe(true);
    }
    expect(inventory.some((entry) => entry.path === "scripts/verification/current-role-database.ts")).toBe(true);
    for (const path of [
      "src/application/tracking-model.ts",
      "app/teacher/_lib/compatibility.ts",
      "app/munkatars/beosztas/route.ts",
      "app/munkatars/beosztas/[id]/route.ts",
    ])
      expect(inventory.some((entry) => entry.path === path)).toBe(true);
    // The synthetic mode is gone: none of its files or folders is part of the production inventory.
    expect(
      inventory.filter((entry) =>
        /^(src\/(parent-web|admin-core|admin-advanced|teacher-web|teacher-tracking)\/|src\/runtime\/(synthetic|session)\/|src\/runtime\/ProfileSelector|app\/belepes\/|app\/api\/synthetic\/)/.test(
          entry.path,
        ),
      ),
    ).toEqual([]);
    expect(inventory.some(entry => entry.path.startsWith("src/staff-") || entry.path === "src/application/staff-facade.ts")).toBe(false);
    for (const path of [
      "src/access/role-policy.ts",
      "src/access/legacy-role-conversion.ts",
      "src/access/session-grants.ts",
    ]) {
      expect(inventory.some((entry) => entry.path === path)).toBe(true);
    }
  });
});
