import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { APP, assertRunningStack, qaEnvironment } from "../../../scripts/qa/cli.ts";
import { actor, pilotDb, session, signIn, submit } from "../support/pilot-target.ts";
import {
  acceptInvitation,
  dutyFixture,
  familyFixture,
  groups,
  marker,
  one,
  places,
  removeFamily,
  sendInvitation,
} from "../support/pilot-fixtures.ts";

async function workbook({
  invalid = false,
  malformed = false,
  name = marker(),
  allTabs = false,
  groupName = "",
} = {}) {
  const gen = (await import(
    pathToFileURL(join(APP, "scripts/spreadsheet-load/build-fixture.ts")).href
  )) as typeof import("../../../scripts/spreadsheet-load/build-fixture.ts");
  const source = JSON.parse(
    readFileSync(join(APP, "tests/fixtures/fictitious/workbook-source.json"), "utf8"),
  );
  const [familySheet, todoSheet, bookSheet] = source.sheets;
  const control = marker();
  const childA = `${name} Egy`,
    childB = `${control} Kettő`;
  const email = `iqa-wb-${randomBytes(8).toString("hex")}@example.test`;
  const sibling = `iqa-wb-${randomBytes(8).toString("hex")}@example.test`;
  const openTopic = `${name} Nyitott`;
  const doneTopic = `${name} Elvégzett`;
  const bookTitle = `${name} Könyv`;
  const invalidBook = `${name} Hibás könyv`;
  const groupTopic = `${name} Csoportfeladat`;
  const typedBook = `${name} Közösségi könyv`;
  const typedOwner = `${name} Közösségi polc`;
  const familyHeader = [...familySheet.rows[0]];
  if (malformed) familyHeader[0] = "Fiktív hibás fejléc";
  const minimal = {
    sheets: [
      {
        name: familySheet.name,
        rows: [
          familyHeader,
          [`${name} Szülő`, childA, null, email],
          ...(invalid ? [[`${name} Másik szülő`, childA, null, "hibás cím"]] : []),
          [`${control} Szülő`, childB, null, sibling],
        ],
      },
      {
        name: todoSheet.name,
        rows: [
          ...todoSheet.rows.slice(0, 3),
          ...(allTabs
            ? [
                [openTopic, null, 2],
                [doneTopic, "Kész", 1, null, null, null, "2026.11.06."],
                ...(groupName ? [[groupTopic, null, 3]] : []),
              ]
            : []),
        ],
      },
      {
        name: bookSheet.name,
        rows: [
          ...bookSheet.rows.slice(0, 2),
          ...(allTabs
            ? [
                [bookTitle, "Kitalált szerző", "Kitalált leírás", `${name} Szülő`],
                [invalidBook, null, null, "Kitalált ismeretlen"],
                ...(groupName ? [[typedBook, "Fiktív szerző", null, typedOwner]] : []),
              ]
            : []),
        ],
      },
    ],
  };
  const mapping = {
    ownerByTopic: allTabs
      ? [
          ...[openTopic, doneTopic].map((topic) => ({ topic, ownerKind: "family", owner: name })),
          ...(groupName ? [{ topic: groupTopic, ownerKind: "group", owner: groupName }] : []),
        ]
      : [],
    ...(groupName ? { bookOwnerByCell: [{ ownerCell: typedOwner, keepAsText: true }] } : {}),
    familyByChildCell: [
      { childCell: childA, family: name },
      { childCell: childB, family: control },
    ],
    parentCountByFamily: [
      { family: name, count: invalid ? 2 : 1 },
      { family: control, count: 1 },
    ],
  };
  const path = await mkdtemp(join(tmpdir(), "waldorf-independent-fixture-"));
  await writeFile(join(path, "fiction.xlsx"), gen.buildFixture(JSON.stringify(minimal)), {
    mode: 0o600,
  });
  await writeFile(join(path, "mapping.json"), JSON.stringify(mapping), { mode: 0o600 });
  return {
    path,
    name,
    control,
    email,
    openTopic,
    doneTopic,
    bookTitle,
    invalidBook,
    groupTopic,
    typedBook,
    typedOwner,
  };
}

async function load(
  path: string,
  key: "correct" | "missing" | "different" = "correct",
  disconnectAfterOne = false,
) {
  const values = qaEnvironment();
  assertRunningStack();
  const runner = (await import(
    pathToFileURL(join(APP, "scripts/spreadsheet-load/runner.ts")).href
  )) as typeof import("../../../scripts/spreadsheet-load/runner.ts");
  const fingerprints = (await import(
    pathToFileURL(join(APP, "src/data/family-fingerprint.ts")).href
  )) as typeof import("../../../src/data/family-fingerprint.ts");
  const lines: string[] = [];
  const code = await runner.run({
    args: ["--workbook", join(path, "fiction.xlsx"), "--mapping", join(path, "mapping.json")],
    write: (line) => lines.push(line),
    settings: () => ({ databaseUrl: values.DATABASE_URL!, apiUrl: values.SUPABASE_URL! }),
    fingerprintKey: () =>
      fingerprints.readFingerprintKey({
        FAMILY_FINGERPRINT_KEY:
          key === "correct"
            ? values.FAMILY_FINGERPRINT_KEY
            : key === "different"
              ? randomBytes(32).toString("hex")
              : undefined,
      }),
    connect: async (url) => {
      const db = await pilotDb(url);
      let lost = false;
      let closed = false;
      let familyCalls = 0;
      db.on("error", () => {
        lost = true;
      });
      return {
        async query(sql, params) {
          if (disconnectAfterOne && sql.includes("migration_load_family") && ++familyCalls === 2) {
            lost = true;
            closed = true;
            await db.end();
            throw new Error("Controlled closure of the second QA-only workbook command");
          }
          return db.query(sql, params);
        },
        end: async () => {
          if (!closed) await db.end();
        },
        isLost: () => lost,
      };
    },
  });
  return { code, lines };
}

async function finalise(page: Page, family: string) {
  await page.goto("/admin/adatvedelem");
  const check = page.getByTestId(`admin-lifecycle-confirm-${family}`);
  await expect(check).toBeVisible();
  await check.check();
  await submit(page, `admin-lifecycle-run-${family}-submit-button`);
  // The candidate is invalidated as soon as the mutation commits. Verify the committed state
  // separately so missing feedback does not prevent the workbook regression from running.
  // QA-36-06: the outcome is shown in the page-level result region, because the family's own form
  // disappears with the candidate.
  await expect
    .soft(
      page.getByTestId("admin-lifecycle-result-message"),
      "finalisation shows an explicit outcome to the operator",
    )
    .toBeVisible();
}

test("IQA-03-01 removes future manual place and blocks the old account", async ({ browser }) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const parent = await session(browser);
  try {
    const f = await familyFixture(db, 2);
    const person = f.parents[0]!;
    await acceptInvitation(parent.page, await sendInvitation(admin.page, f.family, person), person);
    const future = await dutyFixture(db, { family: f.family });
    const history = await dutyFixture(db, { family: f.family, minutes: -3000 });
    const control = await familyFixture(db);
    const unrelated = await dutyFixture(db, { family: control.family });
    await removeFamily(admin.page, f.family);
    expect((await one(db, "select status from families where id=$1", [f.family])).status).toBe(
      "archived",
    );
    expect(await places(db, future.id)).toHaveLength(0);
    expect(await places(db, history.id)).toHaveLength(1);
    expect(await places(db, unrelated.id)).toHaveLength(1);
    expect(
      (
        await one(
          db,
          "select count(*)::int as n from parents where family_id=$1 and account_id is not null",
          [f.family],
        )
      ).n,
    ).toBe(0);
    await parent.page.goto("/szulo/fiokom");
    await expect(parent.page.getByRole("heading", { name: /fiókom/i })).toHaveCount(0);
    for (const label of ["teacher-1", "parent-2", "group-admin-1"]) {
      const probe = await session(browser, actor(label));
      try {
        await probe.page.goto(`/admin/nyilvantartasok/${control.family}/eltavolitas`);
        await expect(probe.page.getByTestId("admin-family-remove-form-submit-button")).toHaveCount(
          0,
        );
      } finally {
        await probe.context.close();
      }
    }
  } finally {
    await Promise.all([db.end(), admin.context.close(), parent.context.close()]);
  }
});

test("IQA-03-02 restore needs a new invitation to the same address", async ({ browser }) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const parent = await session(browser);
  try {
    const f = await familyFixture(db);
    const person = f.parents[0]!;
    const original = await sendInvitation(admin.page, f.family, person);
    await acceptInvitation(parent.page, original, person);
    const before = (await one(db, "select account_id from parents where id=$1", [person.id]))
      .account_id;
    await removeFamily(admin.page, f.family);
    await admin.page.goto(`/admin/archivum/${f.family}`);
    await submit(admin.page, "admin-record-restore-form-submit-button");
    await expect
      .poll(
        async () => (await one(db, "select status from families where id=$1", [f.family])).status,
      )
      .toBe("active");
    expect(
      (await one(db, "select account_id from parents where id=$1", [person.id])).account_id,
    ).toBeNull();
    await parent.page.goto("/szulo/fiokom");
    await expect(parent.page.getByRole("heading", { name: /fiókom/i })).toHaveCount(0);
    await admin.page.goto(`/admin/nyilvantartasok/${f.family}`);
    await admin.page.getByTestId("admin-parent-0-email-input").fill(person.email);
    await submit(admin.page, "admin-record-edit-form-submit-button");
    const fresh = { ...person, password: `ÚjTeszt-${randomBytes(8).toString("hex")}-7` };
    const link = await sendInvitation(admin.page, f.family, fresh, 1);
    const after = await session(browser);
    const old = await session(browser);
    try {
      await old.page.goto(original);
      await expect(old.page.getByTestId("real-invitation-not-valid")).toBeVisible();
      await acceptInvitation(after.page, link, fresh);
      expect(
        (await one(db, "select account_id from parents where id=$1", [person.id])).account_id,
      ).toBe(before);
      const account = await one(db, "select count(*)::int as n from auth.users where email=$1", [
        person.email,
      ]);
      expect(account.n).toBe(1);
      await signIn(old.page, person);
      await expect(old.page.getByTestId("sign-in-email")).toBeVisible();
      const newLogin = await session(browser, fresh);
      await newLogin.context.close();
    } finally {
      await Promise.all([after.context.close(), old.context.close()]);
    }
  } finally {
    await Promise.all([db.end(), admin.context.close(), parent.context.close()]);
  }
});

test("IQA-03-03 unchanged workbook replay, renamed family deletion and refused original row", async ({
  browser,
}, info) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const f = await workbook();
  try {
    const seed = await load(f.path);
    await info.attach("initial-row-counts", {
      body: Buffer.from(JSON.stringify(seed)),
      contentType: "application/json",
    });
    expect(seed.code).toBe(0);
    const original = await one(db, "select id from families where display_name=$1", [f.name]);
    const control = await one(db, "select id from families where display_name=$1", [f.control]);
    const again = await load(f.path);
    expect(again.code).toBe(0);
    expect(again.lines.some((l) => /families:.*already loaded 2/.test(l))).toBe(true);
    const newName = marker();
    await admin.page.goto(`/admin/nyilvantartasok/${original.id}`);
    await admin.page.getByTestId("admin-record-title-input").fill(newName);
    await submit(admin.page, "admin-record-edit-form-submit-button");
    expect(
      (await one(db, "select display_name from families where id=$1", [original.id])).display_name,
    ).toBe(newName);
    await removeFamily(admin.page, original.id);
    // Age just this fictitious record to exercise the existing 30-day gate without changing any system clock.
    await db.query("update families set archived_at=now()-interval '31 days' where id=$1", [
      original.id,
    ]);
    await finalise(admin.page, original.id);
    expect(
      (await one(db, "select count(*)::int as n from families where id=$1", [original.id])).n,
    ).toBe(0);
    const reloaded = await load(f.path);
    await info.attach("reloaded-row-counts", {
      body: Buffer.from(JSON.stringify(reloaded)),
      contentType: "application/json",
    });
    expect(reloaded.code).toBe(1);
    expect(reloaded.lines.some((l) => l.includes("family_blocked") && /\b2\b/.test(l))).toBe(true);
    expect(
      (
        await one(db, "select count(*)::int as n from families where display_name in ($1,$2)", [
          f.name,
          newName,
        ])
      ).n,
    ).toBe(0);
    expect((await one(db, "select id from families where display_name=$1", [f.control])).id).toBe(
      control.id,
    );
    expect(
      (await one(db, "select count(*)::int as n from auth.users where email=$1", [f.email])).n,
    ).toBe(0);
    const renamed = await workbook({ name: newName });
    try {
      const currentName = await load(renamed.path);
      expect(currentName.code).toBe(1);
      expect(
        currentName.lines.some((line) => line.includes("families rows 2: family_blocked")),
      ).toBe(true);
      expect(
        (await one(db, "select count(*)::int as n from families where display_name=$1", [newName]))
          .n,
      ).toBe(0);
    } finally {
      await rm(renamed.path, { recursive: true });
    }
  } finally {
    await Promise.all([db.end(), admin.context.close(), rm(f.path, { recursive: true })]);
  }
});

test("IQA-03-04 manual family with historical duty is anonymised and workbook blocks the same name", async ({
  browser,
}, info) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const family = await familyFixture(db);
  const f = await workbook({ name: family.name });
  try {
    const history = await dutyFixture(db, { family: family.family, minutes: -3000 });
    await removeFamily(admin.page, family.family);
    await db.query("update families set archived_at=now()-interval '31 days' where id=$1", [
      family.family,
    ]);
    await finalise(admin.page, family.family);
    const row = await one(
      db,
      "select anonymized_at is not null as anonymized from families where id=$1",
      [family.family],
    );
    expect(row.anonymized).toBe(true);
    expect(await places(db, history.id)).toHaveLength(1);
    const result = await load(f.path);
    await info.attach("anonymised-reload", {
      body: Buffer.from(JSON.stringify(result)),
      contentType: "application/json",
    });
    expect(result.code).toBe(1);
    expect(result.lines.some((l) => l.includes("family_blocked") && /\b2\b/.test(l))).toBe(true);
    expect(
      (
        await one(db, "select count(*)::int as n from families where display_name=$1", [
          family.name,
        ])
      ).n,
    ).toBe(0);
    expect(
      (await one(db, "select count(*)::int as n from families where display_name=$1", [f.control]))
        .n,
    ).toBe(1);
  } finally {
    await Promise.all([db.end(), admin.context.close(), rm(f.path, { recursive: true })]);
  }
});

test("IQA-03-05 single parent removal erases Auth and preserves the other parent", async ({
  browser,
}) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const a = await session(browser);
  const b = await session(browser);
  try {
    const f = await familyFixture(db, 2);
    const [first, second] = f.parents;
    await acceptInvitation(a.page, await sendInvitation(admin.page, f.family, first!), first!);
    await acceptInvitation(b.page, await sendInvitation(admin.page, f.family, second!), second!);
    await admin.page.goto(`/admin/nyilvantartasok/${f.family}/szulo/${first!.id}/eltavolitas`);
    await submit(admin.page, "admin-parent-remove-form-submit-button");
    await expect(admin.page.getByTestId("admin-removal-success")).toBeVisible();
    const counts = await one(
      db,
      "select (select count(*)::int from auth.users where email=$1) as removed," +
        "(select count(*)::int from auth.users where email=$2) as retained",
      [first!.email, second!.email],
    );
    expect(counts).toEqual({ removed: 0, retained: 1 });
    await a.page.goto("/szulo/fiokom");
    await expect(a.page.getByRole("heading", { name: /fiókom/i })).toHaveCount(0);
    await b.page.goto("/szulo/fiokom");
    await expect(b.page.getByRole("heading", { name: /fiókom/i })).toBeVisible();
  } finally {
    await Promise.all([db.end(), admin.context.close(), a.context.close(), b.context.close()]);
  }
});

test("IQA-03-06 stale removal form repeats the result without a second removal", async ({
  browser,
}) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const old = await session(browser, actor("super-admin"));
  try {
    const f = await familyFixture(db);
    await old.page.goto(`/admin/nyilvantartasok/${f.family}/eltavolitas`);
    await expect(old.page.getByTestId("admin-family-remove-form-submit-button")).toBeVisible();
    await removeFamily(admin.page, f.family);
    const after = await one(db, "select status,version from families where id=$1", [f.family]);
    await submit(old.page, "admin-family-remove-form-submit-button");
    const again = await one(db, "select status,version from families where id=$1", [f.family]);
    expect(again).toEqual(after);
    expect(again.status).toBe("archived");
  } finally {
    await Promise.all([db.end(), admin.context.close(), old.context.close()]);
  }
});

test("IQA-03-07 malformed structure and bad keys stop; invalid parent refuses its family", async ({}, info) => {
  const db = await pilotDb();
  const malformed = await workbook({ malformed: true });
  const valid = await workbook();
  const invalid = await workbook({ invalid: true });
  try {
    const count = async (...names: string[]) =>
      (await one(db, "select count(*)::int as n from families where display_name=any($1)", [names]))
        .n;
    const init = await load(valid.path); // Establish the correct key on the fenced QA database.
    expect(init.code).toBe(0);
    for (const [f, key] of [
      [malformed, "correct"],
      [invalid, "missing"],
      [invalid, "different"],
    ] as const) {
      const result = await load(f.path, key);
      expect(result.code).toBe(1);
      expect(result.lines.some((line) => line.includes("not_due"))).toBe(true);
      expect(await count(f.name, f.control)).toBe(0);
    }
    const result = await load(invalid.path);
    await info.attach("invalid-parent-summary", {
      body: Buffer.from(JSON.stringify(result)),
      contentType: "application/json",
    });
    expect(result.code).toBe(1);
    expect(await count(invalid.name)).toBe(0);
    expect(await count(invalid.control)).toBe(1);
  } finally {
    await Promise.all([
      db.end(),
      ...[malformed, valid, invalid].map((f) => rm(f.path, { recursive: true })),
    ]);
  }
});

test("IQA-03-08 removal and manual assignment share a consistent family boundary in both orders", async ({
  browser,
}, info) => {
  const db = await pilotDb();
  const watcher = await pilotDb(undefined, true);
  try {
    for (const lead of ["remove", "assign"] as const) {
      const remover = await session(browser, actor("super-admin"));
      const assigner = await session(browser, actor("super-admin"));
      try {
        const f = await familyFixture(db);
        const t = await dutyFixture(db);
        await Promise.all([
          remover.page.goto(`/admin/nyilvantartasok/${f.family}/eltavolitas`),
          assigner.page.goto(`/admin/feladatok/${t.id}`),
        ]);
        await assigner.page.getByTestId("admin-assignment-family-select").selectOption(f.family);
        const operations = {
          remove: () => submit(remover.page, "admin-family-remove-form-submit-button"),
          assign: () => submit(assigner.page, "admin-assignment-form-submit-button"),
        };
        const blocked = async () =>
          (
            await one(
              watcher,
              "select count(*)::int as n from pg_stat_activity where " +
                "(query ilike '%family_archive%' or query ilike '%assignment_assign%') " +
                "and cardinality(pg_blocking_pids(pid))>0",
            )
          ).n;
        await db.query("begin");
        await db.query("select id from families where id=$1 for update", [f.family]);
        const pending: Promise<unknown>[] = [];
        try {
          const first = operations[lead]();
          pending.push(first);
          void first.catch(() => undefined);
          await expect.poll(blocked, { timeout: 3500 }).toBe(1);
          const second = operations[lead === "remove" ? "assign" : "remove"]();
          pending.push(second);
          void second.catch(() => undefined);
          await expect.poll(blocked, { timeout: 3500 }).toBe(2);
          await info.attach("family-lock-order", {
            contentType: "application/json",
            body: Buffer.from(JSON.stringify({ lead, waiting: 2 })),
          });
        } finally {
          await db.query("commit");
          await Promise.allSettled(pending);
        }
        await expect(remover.page.getByTestId("admin-removal-success")).toBeVisible();
        const final = await db.query(
          "select status from assignments where task_id=$1 and family_id=$2",
          [t.id, f.family],
        );
        expect(final.rows).toEqual(lead === "assign" ? [{ status: "removed" }] : []);
        expect((await one(db, "select status from families where id=$1", [f.family])).status).toBe(
          "archived",
        );
      } finally {
        await Promise.all([remover.context.close(), assigner.context.close()]);
      }
    }
  } finally {
    await Promise.all([db.end(), watcher.end()]);
  }
});

test("IQA-03-09 final deletion and reload serialize on the same fictitious family in both orders", async ({
  browser,
}, info) => {
  const db = await pilotDb();
  const watcher = await pilotDb(undefined, true);
  const admin = await session(browser, actor("super-admin"));
  const fp = (await import(
    pathToFileURL(join(APP, "src/data/family-fingerprint.ts")).href
  )) as typeof import("../../../src/data/family-fingerprint.ts");
  const parsed = fp.readFingerprintKey(qaEnvironment());
  if (!parsed.ok) throw new Error("QA key unavailable for timing gate");
  try {
    for (const lead of ["delete", "load"] as const) {
      const f = await workbook();
      try {
        expect((await load(f.path)).code).toBe(0);
        const family = (await one(db, "select id from families where display_name=$1", [f.name]))
          .id;
        await removeFamily(admin.page, family);
        await db.query("update families set archived_at=now()-interval '31 days' where id=$1", [
          family,
        ]);
        await admin.page.goto("/admin/adatvedelem");
        await admin.page.getByTestId(`admin-lifecycle-confirm-${family}`).check();
        const operations = {
          delete: () => submit(admin.page, `admin-lifecycle-run-${family}-submit-button`),
          load: () => load(f.path),
        };
        const blocked = async () =>
          (
            await one(
              watcher,
              "select count(*)::int as n from pg_stat_activity where " +
                "(query ilike '%migration_load_family%' or query ilike '%lifecycle_run%') " +
                "and cardinality(pg_blocking_pids(pid))>0",
            )
          ).n;
        await db.query("begin");
        await db.query("select platform_fingerprint_lock($1)", [
          fp.familyFingerprint(parsed.key, f.name),
        ]);
        let reloaded: ReturnType<typeof load> | undefined;
        const pending: Promise<unknown>[] = [];
        try {
          const first = lead === "load" ? (reloaded = operations.load()) : operations.delete();
          pending.push(first);
          void first.catch(() => undefined);
          await expect.poll(blocked, { timeout: 3500 }).toBe(1);
          const second = lead === "delete" ? (reloaded = operations.load()) : operations.delete();
          pending.push(second);
          void second.catch(() => undefined);
          await expect.poll(blocked, { timeout: 3500 }).toBe(2);
        } finally {
          await db.query("commit");
          await Promise.allSettled(pending);
        }
        const result = await reloaded;
        if (!result) throw new Error("QA workbook operation was not submitted");
        await info.attach("fingerprint-lock-order", {
          contentType: "application/json",
          body: Buffer.from(
            JSON.stringify({
              lead,
              waiting: 2,
              result,
            }),
          ),
        });
        expect(result.code).toBe(lead === "delete" ? 1 : 0);
        expect(result.lines.some((l) => l.includes("family_blocked"))).toBe(lead === "delete");
        expect(
          (await one(db, "select count(*)::int as n from families where display_name=$1", [f.name]))
            .n,
        ).toBe(0);
        expect(
          (await one(db, "select count(*)::int as n from auth.users where email=$1", [f.email])).n,
        ).toBe(0);
      } finally {
        await rm(f.path, { recursive: true });
      }
    }
  } finally {
    await Promise.all([db.end(), watcher.end(), admin.context.close()]);
  }
});

test("IQA-03-07 interrupted workbook load keeps completed writes and reruns without duplication", async ({}, info) => {
  const db = await pilotDb();
  const f = await workbook();
  try {
    const interrupted = await load(f.path, "correct", true);
    expect(interrupted.code).toBe(1);
    expect(interrupted.lines.some((line) => line.includes("connection_lost"))).toBe(true);
    const before = (
      await db.query("select id,display_name from families where display_name=any($1)", [
        [f.name, f.control],
      ])
    ).rows;
    expect(before).toHaveLength(1);
    const rerun = await load(f.path);
    expect(rerun.code).toBe(0);
    expect(rerun.lines.some((line) => /families:.*loaded 1, already loaded 1/.test(line))).toBe(
      true,
    );
    const after = (
      await db.query("select id,display_name from families where display_name=any($1)", [
        [f.name, f.control],
      ])
    ).rows;
    expect(after).toHaveLength(2);
    expect(after.map((row) => row.id)).toContain(before[0]!.id);
    await info.attach("interruption-recovery", {
      contentType: "application/json",
      body: Buffer.from(JSON.stringify({ interrupted, rerun })),
    });
  } finally {
    await Promise.all([db.end(), rm(f.path, { recursive: true })]);
  }
});

test("IQA-03-06 stale finalisation preview cannot turn deletion into anonymisation", async ({
  browser,
}) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  try {
    const f = await familyFixture(db);
    await removeFamily(admin.page, f.family);
    await db.query("update families set archived_at=now()-interval '31 days' where id=$1", [
      f.family,
    ]);
    await admin.page.goto("/admin/adatvedelem");
    const selector = `admin-lifecycle-run-${f.family}`;
    const form = admin.page.getByTestId(selector);
    await expect(form.locator('input[name="expectedOutcome"]')).toHaveValue("deleted");
    await admin.page.getByTestId(`admin-lifecycle-confirm-${f.family}`).check();
    // A historical reference exists when the approved command rechecks the stale preview.
    const history = await dutyFixture(db, { family: f.family, minutes: -3000 });
    await submit(admin.page, `${selector}-submit-button`);
    const family = await one(
      db,
      "select anonymized_at is not null as anonymized from families where id=$1",
      [f.family],
    );
    expect(family.anonymized).toBe(false);
    expect(await places(db, history.id)).toHaveLength(1);
  } finally {
    await Promise.all([db.end(), admin.context.close()]);
  }
});

test("FULL-D06 three-tab fictitious workbook preserves valid links, done history, row refusals and replay", async ({}, info) => {
  const f = await workbook({ allTabs: true });
  const db = await pilotDb();
  try {
    const initial = await load(f.path);
    expect(initial.lines.join("\n")).not.toContain(f.name);
    expect(initial.lines.join("\n")).not.toContain(f.email);
    expect(initial.lines.join("\n")).toMatch(/books.*4/i);
    const family = await one(db, "select id from families where display_name=$1", [f.name]);
    expect(
      (await one(db, "select count(*)::int as n from parents where family_id=$1", [family.id])).n,
    ).toBe(1);
    expect(
      (await one(db, "select count(*)::int as n from children where family_id=$1", [family.id])).n,
    ).toBe(1);
    const snapshot = async () => ({
      tasks: (
        await db.query(
          "select id,owner_family_id,topic,priority,status,done_at is not null as completed from todo_tasks where topic=any($1) order by topic",
          [[f.openTopic, f.doneTopic]],
        )
      ).rows,
      books: (
        await db.query(
          "select b.id,b.title,p.family_id from books b left join parents p on p.id=b.owner_parent_id where b.title=any($1)",
          [[f.bookTitle, f.invalidBook]],
        )
      ).rows,
    });
    const first = await snapshot();
    expect(first.tasks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          owner_family_id: family.id,
          topic: f.openTopic,
          status: "open",
          priority: 2,
          completed: false,
        }),
        expect.objectContaining({
          owner_family_id: family.id,
          topic: f.doneTopic,
          status: "done",
          priority: 1,
          completed: true,
        }),
      ]),
    );
    expect(first.books).toEqual([
      expect.objectContaining({ title: f.bookTitle, family_id: family.id }),
    ]);
    const replay = await load(f.path);
    expect(await snapshot()).toEqual(first);
    await info.attach("safe-loader-counts", {
      body: [...initial.lines, ...replay.lines].join("\n"),
      contentType: "text/plain",
    });
  } finally {
    await db.end();
    await rm(f.path, { recursive: true, force: true });
  }
});

test("COMP-LOAD invented mapped group tasks and typed book owners survive the real migration and replay", async ({
  browser,
}, info) => {
  const db = await pilotDb();
  const [group] = await groups(db);
  const f = await workbook({ allTabs: true, groupName: group!.name });
  const reader = await session(browser, actor("parent-1"));
  try {
    const initial = await load(f.path);
    expect(initial.lines.join("\n")).not.toContain(f.name);
    const task = await one(db, "select id,owner_group_id,priority from todo_tasks where topic=$1", [
      f.groupTopic,
    ]);
    expect(task).toMatchObject({ owner_group_id: group!.id, priority: 3 });
    const book = await one(db, "select id,owner_parent_id,owner_name from books where title=$1", [
      f.typedBook,
    ]);
    expect(book).toMatchObject({ owner_parent_id: null, owner_name: f.typedOwner });
    await reader.page.goto(`/szulo/konyvtar/${book.id}`);
    await expect(reader.page.getByRole("heading", { name: f.typedBook })).toBeVisible();
    await expect(
      reader.page.getByText(`Tulajdonos: ${f.typedOwner}`, { exact: true }),
    ).toBeVisible();
    const replay = await load(f.path);
    expect(
      await one(db, "select id,owner_group_id,priority from todo_tasks where topic=$1", [
        f.groupTopic,
      ]),
    ).toEqual(task);
    expect(
      await one(db, "select id,owner_parent_id,owner_name from books where title=$1", [
        f.typedBook,
      ]),
    ).toEqual(book);
    await info.attach("safe-mapped-loader-counts", {
      body: [...initial.lines, ...replay.lines].join("\n"),
      contentType: "text/plain",
    });
  } finally {
    await Promise.all([
      db.end(),
      reader.context.close(),
      rm(f.path, { recursive: true, force: true }),
    ]);
  }
});
