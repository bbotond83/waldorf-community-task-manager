import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import { OFFSET_VARIABLE } from "../../scripts/db/moved-clock-preload.ts";
import { PUBLISHED_PORTS } from "../../scripts/db/stack.ts";
import { ERASURE_TEXTS } from "../../src/data/copy.ts";
import { endRemovedParentSignIn } from "../../src/identity/accounts.ts";
import { createAdminAccess } from "../../src/identity/admin-client.ts";
import { generateToken, hashToken } from "../../src/identity/crypto.ts";
import { erasureTargets, runErasures } from "../../src/identity/erasures.ts";
import { createEventEmitter } from "../../src/identity/events.ts";
import { acceptInvitation } from "../../src/identity/invitations.ts";
import { createInvitationMailer, createSmtpTransport } from "../../src/identity/mail.ts";
import { createSignInService } from "../../src/identity/service.ts";
import { resetHousekeepingClockForTests, signIn } from "../../src/identity/sign-in.ts";
import { createDatabaseClient } from "../../src/runtime/database/client.ts";
import {
  callFunction,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  SUPER_ADMIN,
} from "./directory-support.ts";
import { fingerprintOf, TEST_CHECK_VALUE } from "./fingerprint-support.ts";
import { emailHashFor } from "./identity-support.ts";
import {
  FIXTURE_MAPPING,
  FIXTURE_WORKBOOK,
  GARDEN_GROUP,
  prepareOneCommunity,
  RUN_SCHEMA,
  runLoad,
} from "./migration-run-support.ts";
import { familyVersion, parentVersion, type Result, succeeded } from "./removal-support.ts";
import { serviceKey, stackSettings } from "./stack-support.ts";

/**
 * Data safety U2 from end to end, against the local stack and its real sign-in service (FR3.1, FR4, FR5.6, FR5.7,
 * FR5.9; BR5.9): the one-off load through its command, and the invitation, sign-in, removal, restore and erasure steps
 * the way the server runs them. They run in `worker_3` only: the load needs a database with exactly one community, and
 * the default schema is never touched. Every name, address, password and key here is invented.
 */
const settings = stackSettings();
const apiUrl = settings.apiUrl.replace(/\/$/, "");
const SESSION_SECRET = `test-secret-${randomBytes(24).toString("hex")}`;
const APP_URL = "http://127.0.0.1:3000";
/** A port nothing answers on: the sign-in service is "unavailable" for the admin access pointed at it. */
const CLOSED_URL = "http://127.0.0.1:9";
/**
 * Starts with the worker copy's name, as every test account of a worker copy does: the worker reset removes them, and
 * under the moved-clock command the sessions the sign-in service writes for them are moved to the pretend date.
 */
const ADDRESS_PREFIX = `${RUN_SCHEMA}.u2.fl.`;
const BLOCKED_LINE = /^families rows [\d, -]+: family_blocked \(/;

const address = (tag: string) => `${ADDRESS_PREFIX}${tag}@example.test`;
const secret = () => `Pw-${randomBytes(6).toString("hex")}-1`;

describe(`load and sign-in flows from end to end in ${RUN_SCHEMA}`, () => {
  let db: pg.Client;
  const lines: string[] = [];
  const events = createEventEmitter({ secret: SESSION_SECRET, sink: (line) => lines.push(line) });
  const database = createDatabaseClient({
    url: apiUrl,
    publicKey: settings.publicKey,
    sessionSecret: SESSION_SECRET,
    schema: RUN_SCHEMA,
  });
  const service = createSignInService({ url: apiUrl, publicKey: settings.publicKey });
  const admin = createAdminAccess({ url: apiUrl, serviceKey: serviceKey(), schema: RUN_SCHEMA });
  const unavailableAdmin = createAdminAccess({
    url: CLOSED_URL,
    serviceKey: serviceKey(),
    schema: RUN_SCHEMA,
  });
  const mailer = createInvitationMailer({
    transport: createSmtpTransport({ host: "127.0.0.1", port: PUBLISHED_PORTS.smtp }),
    from: "noreply@example.test",
  });
  const invitationDeps = {
    service,
    admin,
    database,
    mailer,
    events,
    appPublicUrl: APP_URL,
  };
  const signInDeps = {
    service,
    admin,
    database,
    events,
    emailKeySecret: SESSION_SECRET,
    // The sign-in service's own clock, which the moved-clock command cannot move (as in identity-server.test.ts).
    now: () => Date.now() - Number(process.env[OFFSET_VARIABLE] ?? 0) * 1000,
  };

  const removeTestUsers = () =>
    db.query("delete from auth.users where email like $1", [`${ADDRESS_PREFIX}%@example.test`]);
  /** The sign-in service's log rows of this file's invented addresses, left by a run that stopped before its erasure. */
  const removeTestLogRows = () =>
    db.query("delete from auth.audit_log_entries where payload::text like $1", [
      `%${ADDRESS_PREFIX}%@example.test%`,
    ]);

  before(async () => {
    db = await openDirectoryDatabase(RUN_SCHEMA);
    await removeTestLogRows();
  });
  after(async () => {
    await removeTestUsers();
    await removeTestLogRows();
    await db.end();
  });
  beforeEach(async () => {
    await prepareOneCommunity(db);
    await removeTestUsers();
    lines.length = 0;
    resetHousekeepingClockForTests();
  });

  const fn = (sql: string, values: unknown[] = []): Promise<Result> =>
    callFunction(db, RUN_SCHEMA, SUPER_ADMIN, sql, values);
  const one = async (sql: string, values: unknown[] = []) =>
    (await db.query(sql, values)).rows[0] as Record<string, unknown> | undefined;
  const familyNamed = async (name: string) =>
    (await one("select id from families where display_name = $1", [name]))?.id as
      string | undefined;

  /**
   * The whole load of the invented workbook through its command; answers the report lines. The invented workbook has
   * refused rows on purpose, so the command ends with 1 every time; the run itself is written.
   */
  async function loadWorkbook(): Promise<readonly string[]> {
    const load = await runLoad(FIXTURE_WORKBOOK, FIXTURE_MAPPING);
    assert.equal(load.code, 1, load.lines.join("\n"));
    assert.ok(load.lines.includes("run record: written"), load.lines.join("\n"));
    return load.lines;
  }
  const blockedLines = (lines: readonly string[]) =>
    lines.filter((line) => BLOCKED_LINE.test(line));

  /** Adds a family by hand, with one parent per address; answers the family and its parents in address order. */
  async function addFamily(name: string, addresses: readonly string[]) {
    succeeded(
      await fn("family_add($1, $2)", [
        nextKey("fl-fa"),
        JSON.stringify({
          display_name: name,
          parents: addresses.map((email, index) => ({
            display_name: `Kitalált Szülő ${index + 1}`,
            email,
          })),
          children: [{ display_name: "Kitalált Gyerek" }],
        }),
      ]),
    );
    const family = (await familyNamed(name))!;
    const parents: string[] = [];
    for (const email of addresses) {
      parents.push(
        (await one(
          `select p.id from parents p join parent_profiles pp on pp.parent_id = p.id
            where p.family_id = $1 and pp.email_on_record = $2`,
          [family, email],
        ))!.id as string,
      );
    }
    return { family, parents };
  }

  /** The admin sends an invitation to the parent's address on record; answers the token of the link. */
  async function invite(parent: string): Promise<string> {
    const token = generateToken();
    const sent = await fn("invitation_send($1, $2, $3, $4)", [
      nextKey("fl-inv"),
      parent,
      hashToken(token),
      emailHashFor(token),
    ]);
    assert.equal(sent.state, "success", JSON.stringify(sent));
    return token;
  }

  /** The person opens the link and chooses a password; answers the account and the tokens of the session. */
  async function accept(token: string, password: string) {
    const accepted = await acceptInvitation(
      { token, password, idempotencyKey: randomUUID() },
      invitationDeps,
    );
    assert.equal(accepted.state, "success", JSON.stringify(accepted));
    assert.ok(accepted.state === "success" && accepted.data.tokens, "signed in after accepting");
    return accepted.data;
  }

  const signInState = async (email: string, password: string) =>
    (await signIn({ email, password }, signInDeps)).state;

  /** The removal confirmation as the server runs it: the database step, then ending the sign-in of each member. */
  async function removeFamilyAsServer(family: string, accounts: readonly string[]) {
    succeeded(
      await fn("family_archive($1, $2, $3)", [
        nextKey("fl-rm"),
        family,
        await familyVersion(db, family),
      ]),
    );
    for (const account of accounts) {
      assert.equal(await endRemovedParentSignIn(account, { admin, events }), "done");
    }
  }

  /** The anonymise-or-delete run with the invented test key after the 30 days; answers the database's answer. */
  async function runAfterThirtyDays(family: string): Promise<Result> {
    await db.query("update families set archived_at = now() - interval '40 days' where id = $1", [
      family,
    ]);
    const name = (await one("select display_name from families where id = $1", [family]))!
      .display_name as string;
    return fn("lifecycle_run($1, $2, $3, true, $4, $5)", [
      nextKey("fl-run"),
      family,
      await familyVersion(db, family),
      TEST_CHECK_VALUE,
      fingerprintOf(name),
    ]);
  }

  /** A past place of the family on a task: history points at it, so the run anonymises it instead of deleting it. */
  const withHistory = async (family: string) => {
    const task = (
      await db.query(
        `insert into tasks (organization_id, group_id, title, capacity, starts_at, ends_at, location)
         values ($1, $2, 'Kitalált múltbeli feladat', 2, now() - interval '60 days',
                 now() - interval '60 days' + interval '2 hours', 'Kitalált hely')
         returning id`,
        [ORGANIZATION, GARDEN_GROUP],
      )
    ).rows[0].id as string;
    await db.query(
      `insert into assignments (organization_id, task_id, family_id, source, status)
       values ($1, $2, $3, 'admin_assign', 'removed')`,
      [ORGANIZATION, task, family],
    );
    assert.equal(
      (await one("select lifecycle_family_still_referenced($1) as referenced", [family]))!
        .referenced,
      true,
    );
  };

  /**
   * Every store that still holds the address: each table of the worker schema, and the sign-in service's users,
   * identities, sessions and log. Empty means the address is erased everywhere (BR5.9).
   */
  async function storesHolding(email: string): Promise<string[]> {
    const pattern = `%${email}%`;
    const tables = (
      await db.query(
        `select table_name from information_schema.tables
          where table_schema = $1 and table_type = 'BASE TABLE' order by table_name`,
        [RUN_SCHEMA],
      )
    ).rows.map((row) => `${RUN_SCHEMA}."${row.table_name as string}"`);
    const found: string[] = [];
    for (const table of [
      ...tables,
      "auth.users",
      "auth.identities",
      "auth.sessions",
      "auth.audit_log_entries",
    ]) {
      const held = await one(
        `select exists (select 1 from ${table} x where x::text ilike $1) as held`,
        [pattern],
      );
      if (held!.held) found.push(table);
    }
    return found;
  }

  const pendingErasures = async () => {
    const listed = await fn("erasure_list()");
    assert.equal(listed.state, "success");
    return (listed as unknown as { items: { erasure_id: string; reason: string }[] }).items;
  };

  const assertNoAddressInEvents = (...emails: string[]) => {
    for (const email of emails) {
      assert.equal(
        lines.some((line) => line.includes(email)),
        false,
        "no event line names an address",
      );
    }
  };

  // ---- R-09 through the load command (FR3.1, FR3.5) ----

  it("R-09: load, rename, remove, delete, load again: the row is blocked, reported and not created again", async () => {
    assert.deepEqual(blockedLines(await loadWorkbook()), []);
    // Every loaded family of the invented workbook owns to-dos or books; one is cleared of them, so the run deletes it.
    const target = (await one(
      `select f.id, f.display_name from families f join migration_loads m on m.family_id = f.id
        order by f.display_name limit 1`,
    )) as { id: string; display_name: string } | undefined;
    assert.ok(target);
    await db.query(
      `delete from todo_tasks where owner_family_id = $1
          or claimant_parent_id in (select id from parents where family_id = $1)
          or done_by_parent_id in (select id from parents where family_id = $1)`,
      [target!.id],
    );
    await db.query(
      "delete from books where owner_parent_id in (select id from parents where family_id = $1)",
      [target!.id],
    );
    assert.equal(
      (await one("select lifecycle_family_still_referenced($1) as referenced", [target!.id]))!
        .referenced,
      false,
      "nothing of history points at the family",
    );
    const renamed = "Kitalált Átnevezett család";
    await db.query("update families set display_name = $2 where id = $1", [target!.id, renamed]);
    await removeFamilyAsServer(target!.id, []);
    assert.equal(succeeded(await runAfterThirtyDays(target!.id)).outcome, "deleted");

    const again = await loadWorkbook();
    assert.equal(blockedLines(again).length, 1, again.join("\n"));
    assert.equal(
      await familyNamed(target!.display_name),
      undefined,
      "the deleted family is not loaded again",
    );
    assert.equal(await familyNamed(renamed), undefined);
    // The report names no family, person or address.
    assert.equal(
      again.some((line) => line.includes(target!.display_name)),
      false,
    );
  });

  it("R-09: load, remove, anonymise, load again: the row is blocked and reported", async () => {
    await loadWorkbook();
    const target = (await one(
      `select f.id, f.display_name from families f join migration_loads m on m.family_id = f.id
        order by f.display_name limit 1`,
    ))! as { id: string; display_name: string };
    await withHistory(target.id);
    await removeFamilyAsServer(target.id, []);
    assert.equal(succeeded(await runAfterThirtyDays(target.id)).outcome, "anonymized");

    const again = await loadWorkbook();
    assert.equal(blockedLines(again).length, 1, again.join("\n"));
    assert.equal(await familyNamed(target.display_name), undefined);
  });

  it("R-09: a hand-added family of a workbook name, removed and run, blocks that row of a later load", async () => {
    // The first family name of the invented workbook, read from a trial load that is then emptied away.
    await loadWorkbook();
    const name = (await one(
      "select f.display_name from families f join migration_loads m on m.family_id = f.id order by f.display_name limit 1",
    ))!.display_name as string;
    await prepareOneCommunity(db);

    const { family } = await addFamily(name, [address("kezi")]);
    await removeFamilyAsServer(family, []);
    succeeded(await runAfterThirtyDays(family));

    const load = await loadWorkbook();
    assert.equal(blockedLines(load).length, 1, load.join("\n"));
    assert.equal(await familyNamed(name), undefined);
  });

  // ---- FR4: restore, invitation at the old address, own account back ----

  it("FR4: add, invite, sign in, remove, restore, invite at the old address, accept: only the new password works", async () => {
    const email = address("tag");
    const { family, parents } = await addFamily("Kitalált Visszatérő család", [email]);
    const firstPassword = secret();
    const first = await accept(await invite(parents[0]!), firstPassword);
    assert.equal(await signInState(email, firstPassword), "success");
    const oldSession = first.tokens!;

    await removeFamilyAsServer(family, [first.accountId]);
    assert.equal(
      (await signInState(email, firstPassword)) === "success",
      false,
      "removed: no sign-in",
    );
    succeeded(
      await fn("family_restore($1, $2, $3)", [
        nextKey("fl-rs"),
        family,
        await familyVersion(db, family),
      ]),
    );
    // The removal cleared the address on record: the admin enters it again before inviting.
    succeeded(
      await fn("parent_edit($1, $2, $3, $4)", [
        nextKey("fl-pe"),
        parents[0],
        await parentVersion(db, parents[0]!),
        JSON.stringify({ email }),
      ]),
    );
    const secondPassword = secret();
    const second = await accept(await invite(parents[0]!), secondPassword);

    assert.equal(second.accountId, first.accountId, "the member gets their own account back");
    assert.equal(await signInState(email, secondPassword), "success");
    assert.notEqual(
      await signInState(email, firstPassword),
      "success",
      "the old password no longer works",
    );
    assert.equal(
      (await service.refresh(oldSession.refreshToken)).ok,
      false,
      "the old session is gone",
    );
    assert.equal(
      (await one("select count(*)::int as n from auth.users where email = $1", [email]))!.n,
      1,
      "no second sign-in user",
    );
    assert.equal(
      (await one("select count(*)::int as n from removed_member_accounts"))!.n,
      0,
      "the kept link is used up",
    );
    assertNoAddressInEvents(email);
  });

  // ---- FR5.9: afterwards no store holds the member's address ----

  async function signedUpFamily(name: string, emails: readonly string[]) {
    const { family, parents } = await addFamily(name, emails);
    const accounts: string[] = [];
    for (const [index, email] of emails.entries()) {
      const password = secret();
      const accepted = await accept(await invite(parents[index]!), password);
      assert.equal(await signInState(email, password), "success");
      accounts.push(accepted.accountId);
    }
    return { family, parents, accounts };
  }

  it("FR5.9: remove then delete: no store holds the members' addresses, the sign-in service included", async () => {
    const emails = [address("torolt1"), address("torolt2")];
    const { family, accounts } = await signedUpFamily("Kitalált Törölt család", emails);
    await removeFamilyAsServer(family, accounts);
    const run = succeeded(await runAfterThirtyDays(family));
    assert.equal(run.outcome, "deleted");
    const summary = await runErasures(erasureTargets((run as Record<string, unknown>).erasures), {
      admin,
      events,
    });
    assert.deepEqual(summary, { erased: 2, pending: 0 });
    for (const email of emails) assert.deepEqual(await storesHolding(email), [], email);
    assert.deepEqual(await pendingErasures(), []);
    assertNoAddressInEvents(...emails);
  });

  it("FR5.9: remove then anonymise: no store holds the member's address, the sign-in service included", async () => {
    const email = address("anonim");
    const { family, accounts } = await signedUpFamily("Kitalált Anonim család", [email]);
    await withHistory(family);
    await removeFamilyAsServer(family, accounts);
    const run = succeeded(await runAfterThirtyDays(family));
    assert.equal(run.outcome, "anonymized");
    const summary = await runErasures(erasureTargets((run as Record<string, unknown>).erasures), {
      admin,
      events,
    });
    assert.deepEqual(summary, { erased: 1, pending: 0 });
    assert.deepEqual(await storesHolding(email), []);
    assertNoAddressInEvents(email);
  });

  it("FR5.9: a parent removed alone: no store holds their address; the other parent keeps theirs", async () => {
    const [leaving, staying] = [address("tavozo"), address("marado")];
    const { parents, accounts } = await signedUpFamily("Kitalált Kétszülős család", [
      leaving,
      staying,
    ]);
    const removed = succeeded(
      await fn("parent_remove($1, $2, $3)", [
        nextKey("fl-rp"),
        parents[0],
        await parentVersion(db, parents[0]!),
      ]),
    );
    assert.equal(await endRemovedParentSignIn(accounts[0]!, { admin, events }), "done");
    const summary = await runErasures(
      erasureTargets((removed as Record<string, unknown>).erasures),
      { admin, events },
    );
    assert.deepEqual(summary, { erased: 1, pending: 0 });
    assert.deepEqual(await storesHolding(leaving), []);
    assert.notDeepEqual(await storesHolding(staying), [], "the other parent is untouched");
    assertNoAddressInEvents(leaving, staying);
  });

  // ---- FR5.6, FR5.7: the sign-in service unavailable, then back ----

  it("FR5.6 and FR5.7: with the sign-in service unavailable the removal is done and the erasure listed; a retry empties the list", async () => {
    const [leaving, staying] = [address("elerhetetlen"), address("tars")];
    const { parents, accounts } = await signedUpFamily("Kitalált Elérhetetlen család", [
      leaving,
      staying,
    ]);
    const removed = succeeded(
      await fn("parent_remove($1, $2, $3)", [
        nextKey("fl-rp"),
        parents[0],
        await parentVersion(db, parents[0]!),
      ]),
    );
    const targets = erasureTargets((removed as Record<string, unknown>).erasures);
    const down = await runErasures(targets, { admin: unavailableAdmin, events });
    assert.deepEqual(down, { erased: 0, pending: 1 }, "the action is done; the erasure waits");
    assert.match(
      ERASURE_TEXTS.pendingNotice(down.pending),
      /^1 bejelentkezési cím törlése még nem sikerült/,
    );
    const listed = await pendingErasures();
    assert.deepEqual(
      listed.map((item) => item.reason),
      ["parent_removed"],
    );
    assert.ok(
      await one("select 1 as found from auth.users where id = $1", [accounts[0]]),
      "the sign-in user is still there",
    );
    assert.equal(JSON.stringify(listed).includes(leaving), false, "the list carries no address");

    // The service is back: the super admin retries from the data protection page.
    const retry = succeeded(
      await fn("erasure_retry_start($1, $2)", [nextKey("fl-retry"), listed[0]!.erasure_id]),
    ) as Record<string, unknown>;
    assert.equal(retry.user_id, accounts[0]);
    const back = await runErasures(
      [{ erasureId: listed[0]!.erasure_id, userId: retry.user_id as string }],
      { admin, events },
    );
    assert.deepEqual(back, { erased: 1, pending: 0 });
    assert.deepEqual(await pendingErasures(), []);
    assert.deepEqual(await storesHolding(leaving), []);
    assertNoAddressInEvents(leaving, staying);
  });
});
