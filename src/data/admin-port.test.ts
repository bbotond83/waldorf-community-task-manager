import assert from "node:assert/strict";
import test from "node:test";
import type { Scope } from "../access/index.ts";
import type { AdminOperation } from "../application/index.ts";
import {
  envelope,
  fakeData,
  ok,
  type FakeHandlers,
  type QueryCall,
} from "../../tests/support/data-fakes.ts";
import {
  familyFingerprint,
  FINGERPRINT_KEY_SETTING,
  type FingerprintKeyResult,
  keyCheckValue,
  readFingerprintKey,
} from "./family-fingerprint.ts";
import {
  ADMIN_NOTIFICATION_USE_CASES,
  createAdminPort,
  DATABASE_ADMIN_OPERATIONS,
} from "./admin-port.ts";

const id = (n: number) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = "aaaaaaaa-0000-4000-8000-000000000001";
const SCOPE: Scope = { id: ORG, type: "organization", organizationId: ORG };
const KEY = "record:save:abc-123";

type Row = Record<string, unknown>;

/** Table reads over in-memory rows: the equality, not-equal, in and ilike steps of the real query. */
function tables(data: Record<string, Row[]>): NonNullable<FakeHandlers["table"]> {
  return (query: QueryCall) => {
    let rows = data[query.table] ?? [];
    // Ordering steps apply last, in reverse, so the first one is the most significant (a stable sort).
    const orderings = query.steps.filter(([step]) => step === "order").reverse();
    for (const [step, column, value] of query.steps) {
      const name = String(column);
      if (step === "eq") rows = rows.filter((row) => row[name] === value);
      if (step === "neq") rows = rows.filter((row) => row[name] !== value);
      if (step === "in") rows = rows.filter((row) => (value as unknown[]).includes(row[name]));
      if (step === "ilike") {
        const needle = String(value).replaceAll("%", "").replaceAll("\\", "").toLowerCase();
        rows = rows.filter((row) => String(row[name]).toLowerCase().includes(needle));
      }
    }
    rows = [...rows];
    for (const [, column, options] of orderings) {
      const name = String(column);
      const descending = (options as { ascending?: boolean } | undefined)?.ascending === false;
      rows.sort((a, b) => {
        const compared = String(a[name] ?? "").localeCompare(String(b[name] ?? ""));
        return descending ? -compared : compared;
      });
    }
    return ok(rows);
  };
}

/** An invented fingerprint key for tests only; never a real one. */
const TEST_KEY_HEX = "0123456789abcdef".repeat(4);
const testKey = () => readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: TEST_KEY_HEX });

function admin(handlers: FakeHandlers, readKey: () => FingerprintKeyResult = testKey) {
  const fake = fakeData(handlers);
  const port = createAdminPort(fake.database, readKey);
  const run = (operation: AdminOperation, payload: Record<string, unknown> = {}, key?: string) =>
    port.execute<unknown>({
      actorId: "ignored",
      operation,
      scope: SCOPE,
      payload,
      ...(key ? { idempotencyKey: key } : {}),
    });
  return { fake, run };
}

const FAMILY = { id: id(1), display_name: "Fenyő család", status: "active", version: 3 };
const CHILD = { id: id(2), family_id: id(1), display_name: "Gergő", status: "active", version: 2 };
const GROUP = {
  id: id(3),
  school_year_id: id(4),
  name: "Boróka",
  description: "A kert gondozása.",
  status: "active",
  version: 5,
};
const YEAR = {
  id: id(4),
  name: "2026/2027",
  starts_on: "2026-09-01",
  ends_on: "2027-06-30",
  status: "archived",
  version: 1,
};

test("the record list merges every kind, sorted by name, and a filter reaches the query", async () => {
  const { fake, run } = admin({
    table: tables({ families: [FAMILY], children: [CHILD], groups: [GROUP], school_years: [YEAR] }),
  });
  const outcome = await run("records.list", {});
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const items = (outcome.data as { items: { title: string; state: string }[] }).items;
  assert.deepEqual(
    items.map((item) => item.title),
    ["2026/2027", "Boróka", "Fenyő család", "Gergő"],
  );
  assert.equal(fake.queries.length, 4);
  const filtered = await run("records.list", { state: "archived", q: "26/20" });
  assert.equal(filtered.state, "success");
  assert.ok(
    fake.queries
      .slice(4)
      .every((query) =>
        query.steps.some(
          ([step, column, value]) => step === "eq" && column === "status" && value === "archived",
        ),
      ),
  );
  assert.ok(fake.queries.slice(4).some((query) => query.steps.some(([step]) => step === "ilike")));
});

test("a search text is matched literally and nothing found is the empty state", async () => {
  const { fake, run } = admin({ table: tables({}) });
  assert.deepEqual(await run("records.list", { q: "100%_x" }), { state: "empty" });
  const pattern = fake.queries[0]?.steps.find(([step]) => step === "ilike")?.[2];
  assert.equal(pattern, "%100\\%\\_x%");
});

test("one record is found by id across the kinds, and an unknown id is denied", async () => {
  const { run } = admin({ table: tables({ groups: [GROUP] }) });
  const found = await run("records.get", { id: id(3) });
  assert.deepEqual(found, {
    state: "success",
    data: {
      id: id(3),
      title: "Boróka",
      state: "active",
      version: 5,
      kind: "group",
      details: { schoolYearId: id(4), description: "A kert gondozása." },
    },
  });
  assert.deepEqual(await run("records.get", { id: id(9) }), { state: "denied" });
  assert.deepEqual(await run("records.get", { id: "placeholder" }), { state: "denied" });
  assert.deepEqual(await run("records.get", {}), { state: "denied" });
});

test("a school year and a child are read with the fields their forms edit", async () => {
  const { run } = admin({ table: tables({ school_years: [YEAR], children: [CHILD] }) });
  assert.deepEqual(await run("records.get", { id: id(4) }), {
    state: "success",
    data: {
      id: id(4),
      title: "2026/2027",
      state: "archived",
      version: 1,
      kind: "school-year",
      details: { startsOn: "2026-09-01", endsOn: "2027-06-30" },
    },
  });
  const child = await run("records.get", { id: id(2) });
  assert.equal(child.state, "success");
  if (child.state === "success") {
    assert.deepEqual((child.data as { details: unknown }).details, { familyId: id(1) });
  }
});

test("a family is read with its active parents, their contact details and children", async () => {
  const { fake, run } = admin({
    table: tables({
      families: [FAMILY],
      parents: [
        {
          id: id(30),
          family_id: id(1),
          status: "active",
          display_name: "Fenyő Anna",
          account_id: id(99),
          version: 4,
        },
        {
          id: id(31),
          family_id: id(1),
          status: "active",
          display_name: "Fenyő Béla",
          account_id: null,
          version: 1,
        },
        {
          id: id(32),
          family_id: id(1),
          status: "archived",
          display_name: "Régi szülő",
          account_id: null,
          version: 1,
        },
      ],
      parent_profiles: [
        {
          parent_id: id(30),
          email_on_record: "anna@example.test",
          phone: "+36 30 111 2222",
        },
      ],
      children: [{ ...CHILD, status: "active" }],
    }),
  });
  const outcome = await run("records.get", { id: id(1) });
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const data = outcome.data as { kind: string; details: Record<string, unknown> };
  assert.equal(data.kind, "family");
  assert.deepEqual(data.details, {
    parents: [
      {
        id: id(30),
        version: 4,
        displayName: "Fenyő Anna",
        email: "anna@example.test",
        phone: "+36 30 111 2222",
        linked: true,
        invitation: "none",
      },
      { id: id(31), version: 1, displayName: "Fenyő Béla", linked: false, invitation: "none" },
    ],
    children: [{ id: id(2), version: 2, displayName: "Gergő" }],
  });
  // No function is called to read a family: the profile text no longer exists here (BR31).
  assert.deepEqual(fake.rpcCalls, []);
});

test("a parent's invitation is read as none, pending or expired", async () => {
  const past = new Date(Date.now() - 86_400_000).toISOString();
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const parent = (n: number) => ({
    id: id(n),
    family_id: id(1),
    status: "active",
    display_name: `Minta ${n}`,
    account_id: null,
    version: 1,
  });
  const { run } = admin({
    table: tables({
      families: [FAMILY],
      parents: [parent(30), parent(31), parent(32), parent(33)],
      invitations: [
        { target_id: id(30), status: "pending", expires_at: future, created_at: past },
        { target_id: id(31), status: "pending", expires_at: past, created_at: past },
        { target_id: id(32), status: "accepted", expires_at: future, created_at: past },
      ],
    }),
  });
  const outcome = await run("records.get", { id: id(1) });
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const parents = (outcome.data as { details: { parents: { invitation: string }[] } }).details
    .parents;
  assert.deepEqual(
    parents.map((entry) => entry.invitation),
    ["pending", "expired", "none", "none"],
  );
});

test("QA-36-07: an archived family carries the database's restore-window answer; an active one asks nothing", async () => {
  const archived = { ...FAMILY, status: "archived" };
  const read = async (answer: () => ReturnType<typeof envelope>, family: Row = archived) => {
    const { fake, run } = admin({ rpc: answer, table: tables({ families: [family] }) });
    const outcome = await run("records.get", { id: id(1) });
    assert.equal(outcome.state, "success");
    const details =
      outcome.state === "success"
        ? (outcome.data as { details: Record<string, unknown> }).details
        : {};
    return { details, calls: fake.rpcCalls };
  };
  const open = await read(() => envelope("success", null, { restore_allowed: true }, id(1)));
  assert.equal(open.details.restoreAllowed, true);
  assert.deepEqual(open.calls, [{ name: "family_restore_window", args: { p_family_id: id(1) } }]);
  const passed = await read(() => envelope("success", null, { restore_allowed: false }, id(1)));
  assert.equal(passed.details.restoreAllowed, false);
  // A group administrator is denied, an anonymised family is not found, a malformed answer has no flag: no field.
  for (const answer of [
    () => envelope("denied", "authorization_denied"),
    () => envelope("validation", "family_not_found"),
    () => envelope("success", null, { restore_allowed: "yes" }, id(1)),
  ]) {
    assert.ok(!("restoreAllowed" in (await read(answer)).details));
  }
  const active = await read(
    () => envelope("success", null, { restore_allowed: true }, id(1)),
    FAMILY,
  );
  assert.ok(!("restoreAllowed" in active.details));
  assert.deepEqual(active.calls, [], "an active family needs no window");
});

test("a family without parents is read with empty lists", async () => {
  const { run } = admin({ table: tables({ families: [FAMILY] }) });
  const outcome = await run("records.get", { id: id(1) });
  assert.equal(outcome.state, "success");
  if (outcome.state === "success") {
    assert.deepEqual((outcome.data as { details: unknown }).details, {
      parents: [],
      children: [],
    });
  }
});

test("a new family is saved with its parents, contact details and children", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 1 }, id(10)),
    table: tables({}),
  });
  const outcome = await run(
    "records.save",
    {
      id: "new",
      expectedVersion: 1,
      kind: "family",
      displayName: "Új család",
      parents: [
        {
          displayName: "Új Anna",
          email: "anna@example.test",
          phone: "+36 30 111 2222",
        },
      ],
      children: [{ displayName: "Új Gyerek" }],
    },
    KEY,
  );
  assert.deepEqual(outcome, {
    state: "success",
    data: { id: id(10), title: "Új család", state: "active", version: 1 },
  });
  assert.deepEqual(fake.rpcCalls[0], {
    name: "directory_save",
    args: {
      p_idempotency_key: KEY,
      p_family: {
        family_id: null,
        display_name: "Új család",
        parents: [
          {
            display_name: "Új Anna",
            contact: { email: "anna@example.test", phone: "+36 30 111 2222" },
          },
        ],
        children: [{ display_name: "Új Gyerek" }],
      },
    },
  });
});

test("a title-only change of a family keeps everything else as it is", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 4 }, id(1)),
    table: tables({ families: [FAMILY] }),
  });
  const outcome = await run(
    "records.save",
    { id: id(1), expectedVersion: 3, kind: "record", title: "Fenyő" },
    KEY,
  );
  assert.deepEqual(outcome, {
    state: "success",
    data: { id: id(1), title: "Fenyő", state: "active", version: 4 },
  });
  assert.deepEqual(fake.rpcCalls[0]?.args.p_family, {
    family_id: id(1),
    expected_version: 3,
    display_name: "Fenyő",
  });
  const same = await run("records.save", { id: id(1), expectedVersion: 3 }, KEY);
  assert.equal(same.state, "success");
  assert.equal((fake.rpcCalls[1]?.args.p_family as Row).display_name, "Fenyő család");
});

test("a stale family version is the conflict the screen maps", async () => {
  const { run } = admin({
    rpc: () => envelope("conflict", "VERSION_CONFLICT"),
    table: tables({ families: [FAMILY] }),
  });
  assert.deepEqual(await run("records.save", { id: id(1), expectedVersion: 1, title: "x" }, KEY), {
    state: "conflict",
    code: "VERSION_CONFLICT",
  });
});

test("a record whose kind is unknown or disagrees with its id is refused before any change", async () => {
  const { fake, run } = admin({ table: tables({ families: [FAMILY] }) });
  assert.deepEqual(await run("records.save", { id: "new", expectedVersion: 1, title: "x" }, KEY), {
    state: "validation",
    fieldErrors: { kind: "VAL-REQUIRED" },
    code: "field_invalid",
  });
  assert.deepEqual(
    await run("records.save", { id: id(1), expectedVersion: 3, kind: "group", title: "x" }, KEY),
    { state: "validation", fieldErrors: { kind: "VAL-INVALID" }, code: "field_invalid" },
  );
  assert.deepEqual(await run("records.save", { id: id(9), expectedVersion: 1, title: "x" }, KEY), {
    state: "denied",
  });
  assert.equal(fake.rpcCalls.length, 0);
});

test("a group is created in a school year and renamed without sending the school year again", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 6 }, id(3)),
    table: tables({ groups: [GROUP] }),
  });
  const created = await run(
    "records.save",
    {
      id: "new",
      expectedVersion: 1,
      kind: "group",
      name: "Napraforgó",
      description: "Rövid leírás.",
      schoolYearId: id(4),
    },
    KEY,
  );
  assert.equal(created.state, "success");
  assert.deepEqual(fake.rpcCalls[0], {
    name: "structure_save",
    args: {
      p_idempotency_key: KEY,
      p_kind: "group",
      p_payload: {
        id: null,
        name: "Napraforgó",
        description: "Rövid leírás.",
        school_year_id: id(4),
      },
    },
  });
  await run("records.save", { id: id(3), expectedVersion: 5, title: "Boróka 2" }, KEY);
  assert.deepEqual(fake.rpcCalls[1]?.args.p_payload, {
    id: id(3),
    expected_version: 5,
    name: "Boróka 2",
    description: "A kert gondozása.",
  });
});

test("a school year keeps its dates unless new ones are sent", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 2 }, id(4)),
    table: tables({ school_years: [YEAR] }),
  });
  await run("records.save", { id: id(4), expectedVersion: 1, name: "2026/27" }, KEY);
  assert.deepEqual(fake.rpcCalls[0]?.args.p_payload, {
    id: id(4),
    expected_version: 1,
    name: "2026/27",
    starts_on: "2026-09-01",
    ends_on: "2027-06-30",
  });
  await run(
    "records.save",
    {
      id: "new",
      expectedVersion: 1,
      kind: "school-year",
      name: "2027/28",
      startsOn: "2027-09-01",
      endsOn: "2028-06-30",
    },
    KEY,
  );
  assert.equal(fake.rpcCalls[1]?.args.p_kind, "school_year");
});

test("a school year sends the changeover date it is given and leaves it out otherwise (BR20.3)", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 2 }, id(4)),
    table: tables({ school_years: [YEAR] }),
  });
  await run(
    "records.save",
    { id: id(4), expectedVersion: 1, name: "2026/27", changeoverDate: "2027-07-15" },
    KEY,
  );
  assert.equal(
    (fake.rpcCalls[0]?.args.p_payload as Record<string, unknown>).changeover_date,
    "2027-07-15",
  );
});

test("a child is saved through its family, whose version is read first, and read back", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 4 }, id(1)),
    table: tables({ families: [FAMILY], children: [CHILD] }),
  });
  const updated = await run(
    "records.save",
    { id: id(2), expectedVersion: 2, title: "Gergő 2" },
    KEY,
  );
  assert.equal(updated.state, "success");
  assert.deepEqual(fake.rpcCalls[0]?.args.p_family, {
    family_id: id(1),
    expected_version: 3,
    display_name: "Fenyő család",
    children: [{ id: id(2), expected_version: 2, display_name: "Gergő 2" }],
  });
  const created = await run(
    "records.save",
    { id: "new", kind: "child", familyId: id(1), title: "Gergő" },
    KEY,
  );
  assert.deepEqual(fake.rpcCalls[1]?.args.p_family, {
    family_id: id(1),
    expected_version: 3,
    display_name: "Fenyő család",
    children: [{ display_name: "Gergő" }],
  });
  assert.deepEqual(created, {
    state: "success",
    data: { id: id(2), title: "Gergő", state: "active", version: 2, kind: "child" },
  });
});

test("a new child is found again as the newest one of that name when names repeat (not the last row by chance)", async () => {
  const older = { ...CHILD, id: id(20), version: 1, created_at: "2026-01-01T10:00:00Z" };
  const newest = { ...CHILD, id: id(21), version: 1, created_at: "2026-03-01T10:00:00Z" };
  const middle = { ...CHILD, id: id(22), version: 1, created_at: "2026-02-01T10:00:00Z" };
  // Rows come back in an order that puts the newest one in the middle, so "the last row" would be wrong.
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 4 }, id(1)),
    table: tables({ families: [FAMILY], children: [older, newest, middle] }),
  });
  const created = await run(
    "records.save",
    { id: "new", kind: "child", familyId: id(1), title: "Gergő" },
    KEY,
  );
  assert.deepEqual(created, {
    state: "success",
    data: { id: id(21), title: "Gergő", state: "active", version: 1, kind: "child" },
  });
  const read = fake.queries.filter((call) => call.table === "children").at(-1);
  assert.deepEqual(
    read?.steps.filter(([step]) => step === "order"),
    [
      ["order", "created_at", { ascending: false }],
      ["order", "id", { ascending: false }],
    ],
  );
});

test("a child without a known family is refused and a refused child change is passed on", async () => {
  const { run } = admin({
    rpc: () => envelope("conflict", "VERSION_CONFLICT"),
    table: tables({ families: [FAMILY], children: [CHILD] }),
  });
  assert.deepEqual(
    await run("records.save", { id: "new", kind: "child", familyId: id(9), title: "x" }, KEY),
    {
      state: "validation",
      fieldErrors: { familyId: "VAL-NOT-FOUND" },
      code: "field_invalid",
    },
  );
  assert.deepEqual(await run("records.save", { id: "new", kind: "child", title: "x" }, KEY), {
    state: "validation",
    fieldErrors: { familyId: "VAL-NOT-FOUND" },
    code: "field_invalid",
  });
  assert.deepEqual(await run("records.save", { id: id(2), expectedVersion: 1, title: "x" }, KEY), {
    state: "conflict",
    code: "VERSION_CONFLICT",
  });
});

test("archiving a family and the other kinds call different functions", async () => {
  const report = {
    steps: [{ block: "duties", to_clear: 1, to_flag: 0 }],
    ended_account_ids: [id(91)],
    groups_left_without_coordinator: [],
    audit_event_id: id(70),
  };
  const { fake, run } = admin({
    rpc: (name) => envelope("success", null, name === "family_archive" ? report : {}, id(1)),
    table: tables({ families: [FAMILY], groups: [GROUP], school_years: [YEAR], children: [CHILD] }),
  });
  const done = { state: "success", data: { completed: true } };
  // Archiving a family is its removal, so the answer also says what the removal did (U14).
  assert.deepEqual(await run("records.archive", { id: id(1), expectedVersion: 3 }, KEY), {
    state: "success",
    data: {
      completed: true,
      removal: {
        subject: { kind: "family", id: id(1) },
        steps: [{ block: "duties", toClear: 1, toFlag: 0 }],
        endedAccountIds: [id(91)],
        groupsLeftWithoutCoordinator: [],
        auditEvidenceId: id(70),
      },
    },
  });
  assert.deepEqual(await run("records.archive", { id: id(3), expectedVersion: 5 }, KEY), done);
  assert.deepEqual(await run("records.restore", { id: id(1), expectedVersion: 3 }, KEY), done);
  assert.deepEqual(await run("records.restore", { id: id(4), expectedVersion: 1 }, KEY), done);
  assert.deepEqual(
    fake.rpcCalls.map((call) => call.name),
    ["family_archive", "directory_archive_item", "family_restore", "directory_restore_item"],
  );
  assert.deepEqual(fake.rpcCalls[1]?.args, {
    p_idempotency_key: KEY,
    p_kind: "group",
    p_id: id(3),
    p_expected_version: 5,
  });
  assert.equal(fake.rpcCalls[3]?.args.p_kind, "school_year");
  assert.deepEqual(await run("records.archive", { id: id(9), expectedVersion: 1 }, KEY), {
    state: "denied",
  });
});

test("restoring an active family is the conflict the screen maps", async () => {
  const { run } = admin({
    rpc: () => envelope("conflict", "RESTORE_CONFLICT"),
    table: tables({ families: [FAMILY] }),
  });
  assert.deepEqual(await run("records.restore", { id: id(1), expectedVersion: 3 }, KEY), {
    state: "conflict",
    code: "RESTORE_CONFLICT",
  });
});

const EVENT = {
  id: id(20),
  group_id: id(3),
  title: "Őszi ünnep",
  location: "Tornaterem",
  starts_at: "2026-11-02T10:00:00+00:00",
  ends_at: "2026-11-02T13:00:00+00:00",
  status: "planned",
  version: 2,
};
const TASK = {
  id: id(21),
  group_id: id(3),
  event_id: id(20),
  title: "Sütés",
  category: "general",
  capacity: 3,
  starts_at: "2026-11-02T10:00:00+00:00",
  ends_at: "2026-11-02T12:00:00+00:00",
  location: "Konyha",
  status: "open",
  version: 4,
  origin_kind: "manual",
};

test("events and tasks are listed together, soonest first, with the screens' status words", async () => {
  const closed = {
    ...TASK,
    id: id(22),
    title: "Zárt",
    status: "closed",
    starts_at: "2026-11-03T10:00:00+00:00",
  };
  const cancelled = {
    ...TASK,
    id: id(23),
    title: "Törölt",
    status: "cancelled",
    starts_at: "2026-11-04T10:00:00+00:00",
  };
  // A rota duty is in the same table and never in the list or the form (BR24.4).
  const rotaDuty = {
    ...TASK,
    id: id(24),
    title: "Belső takarítás",
    origin_kind: "rota_week",
    starts_at: "2026-11-05T10:00:00+00:00",
  };
  const { run } = admin({
    table: tables({ events: [EVENT], tasks: [TASK, closed, cancelled, rotaDuty] }),
  });
  const outcome = await run("tasks.list", {});
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const items = (outcome.data as { items: { id: string; state: string }[] }).items;
  assert.deepEqual(
    items.map((item) => [item.id, item.state]),
    [
      [id(20), "scheduled"],
      [id(21), "open"],
      [id(22), "closed"],
      [id(23), "cancelled"],
    ],
  );
  const open = await run("tasks.list", { state: "open", q: "süt" });
  assert.equal(open.state, "success");
  assert.deepEqual(await run("tasks.list", { state: "scheduled", q: "nincs ilyen" }), {
    state: "empty",
  });
});

test("listed events and tasks carry the kind and the fields their forms edit, with the event settings and tale", async () => {
  const noted = {
    ...EVENT,
    is_summer: true,
    food_signup_on: true,
    signup_deadline: "2026-10-30T18:00:00+00:00",
    notice_lead_days: 3,
    tale: "Egyszer volt, hol nem volt",
  };
  const { run } = admin({ table: tables({ events: [noted], tasks: [TASK] }) });
  const outcome = await run("tasks.list", {});
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const [event, task] = (outcome.data as { items: Record<string, unknown>[] }).items;
  assert.equal(event?.kind, "event");
  assert.deepEqual(event?.details, {
    groupId: id(3),
    startsAt: "2026-11-02T10:00:00+00:00",
    endsAt: "2026-11-02T13:00:00+00:00",
    location: "Tornaterem",
    isSummer: true,
    foodSignupOn: true,
    signupDeadline: "2026-10-30T18:00:00+00:00",
    noticeLeadDays: 3,
    tale: "Egyszer volt, hol nem volt",
  });
  assert.equal(task?.kind, "task");
  assert.deepEqual(task?.details, {
    groupId: id(3),
    eventId: id(20),
    category: "general",
    capacity: 3,
    startsAt: "2026-11-02T10:00:00+00:00",
    endsAt: "2026-11-02T12:00:00+00:00",
    location: "Konyha",
  });
});

test("a title-only change of an event fills the other fields from the stored event", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 3 }, id(20)),
    table: tables({ events: [EVENT], tasks: [TASK] }),
  });
  const outcome = await run(
    "tasks.save",
    { id: id(20), expectedVersion: 2, kind: "event", title: "Őszi ünnep 2" },
    KEY,
  );
  assert.deepEqual(outcome, {
    state: "success",
    data: { id: id(20), title: "Őszi ünnep 2", state: "scheduled", version: 3 },
  });
  assert.deepEqual(fake.rpcCalls[0], {
    name: "event_save",
    args: {
      p_idempotency_key: KEY,
      p_event: {
        id: id(20),
        expected_version: 2,
        group_id: id(3),
        title: "Őszi ünnep 2",
        location: "Tornaterem",
        starts_at: EVENT.starts_at,
        ends_at: EVENT.ends_at,
        status: "planned",
      },
    },
  });
});

test("an event change sends its settings, and an empty notice lead clears the stored one", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 3 }, id(20)),
    table: tables({ events: [EVENT], tasks: [TASK] }),
  });
  await run(
    "tasks.save",
    {
      id: id(20),
      expectedVersion: 2,
      kind: "event",
      title: "Őszi ünnep",
      isSummer: true,
      foodSignupOn: true,
      signupDeadline: "2026-12-01",
      noticeLeadDays: "",
    },
    KEY,
  );
  const sent = fake.rpcCalls[0]?.args.p_event as Row;
  assert.equal(sent.is_summer, true);
  assert.equal(sent.food_signup_on, true);
  assert.equal(sent.signup_deadline, "2026-12-01");
  assert.equal(sent.notice_lead_days, "");
  await run(
    "tasks.save",
    { id: id(20), expectedVersion: 2, kind: "event", title: "Őszi ünnep", noticeLeadDays: 7 },
    KEY,
  );
  assert.equal((fake.rpcCalls[1]?.args.p_event as Row).notice_lead_days, 7);
});

test("a task is changed or created with every field it needs", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 5 }, id(21)),
    table: tables({ events: [EVENT], tasks: [TASK] }),
  });
  const changed = await run(
    "tasks.save",
    { id: id(21), expectedVersion: 4, title: "Sütés 2", capacity: "4" },
    KEY,
  );
  assert.deepEqual(changed, {
    state: "success",
    data: { id: id(21), title: "Sütés 2", state: "open", version: 5 },
  });
  assert.equal((fake.rpcCalls[0]?.args.p_task as Row).capacity, 4);
  assert.equal((fake.rpcCalls[0]?.args.p_task as Row).event_id, id(20));
  await run(
    "tasks.save",
    {
      id: "new",
      expectedVersion: 1,
      kind: "task",
      title: "Új",
      groupId: id(3),
      capacity: 2,
      startsAt: "2026-12-01T10:00:00Z",
      endsAt: "2026-12-01T11:00:00Z",
      status: "closed",
    },
    KEY,
  );
  assert.deepEqual(fake.rpcCalls[1]?.args.p_task, {
    id: null,
    group_id: id(3),
    title: "Új",
    capacity: 2,
    starts_at: "2026-12-01T10:00:00Z",
    ends_at: "2026-12-01T11:00:00Z",
    status: "closed",
  });
});

test("a task or event that does not exist is denied, and a new one needs a kind", async () => {
  const { run } = admin({ table: tables({}), rpc: () => envelope("success") });
  assert.deepEqual(await run("tasks.save", { id: id(9), expectedVersion: 1, title: "x" }, KEY), {
    state: "denied",
  });
  assert.deepEqual(await run("tasks.save", { id: "new", title: "x" }, KEY), {
    state: "validation",
    fieldErrors: { kind: "VAL-REQUIRED" },
    code: "field_invalid",
  });
});

test("an event's settings are passed on when given and left out when not", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 3 }, id(20)),
    table: tables({ events: [EVENT], tasks: [TASK] }),
  });
  await run(
    "tasks.save",
    {
      id: id(20),
      expectedVersion: 2,
      kind: "event",
      isSummer: true,
      foodSignupOn: false,
      signupDeadline: "2026-10-30T18:00:00+00:00",
      noticeLeadDays: 2,
    },
    KEY,
  );
  const body = (fake.rpcCalls[0]?.args as { p_event: Record<string, unknown> }).p_event;
  assert.equal(body.is_summer, true);
  assert.equal(body.food_signup_on, false);
  assert.equal(body.signup_deadline, "2026-10-30T18:00:00+00:00");
  assert.equal(body.notice_lead_days, 2);
  assert.ok(!("coordinator_name" in body));
});

test("giving a place needs a chosen family and returns the task's new version", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 1, task_version: 5 }, id(30)),
  });
  assert.deepEqual(
    await run("assignments.assign", { id: id(21), expectedVersion: 4, familyId: id(1) }, KEY),
    {
      state: "success",
      data: { id: id(21), title: "", state: "assigned", version: 5 },
    },
  );
  assert.deepEqual(fake.rpcCalls[0]?.args, {
    p_idempotency_key: KEY,
    p_task_id: id(21),
    p_family_id: id(1),
    p_expected_version: 4,
  });
  assert.deepEqual(await run("assignments.assign", { id: id(21), expectedVersion: 4 }, KEY), {
    state: "validation",
    fieldErrors: { familyId: "VAL-REQUIRED" },
    code: "field_invalid",
  });
  assert.deepEqual(
    await run("assignments.assign", { id: "x", expectedVersion: 4, familyId: "y" }, KEY),
    {
      state: "denied",
    },
  );
});

test("a full task and a stale version keep the codes the old admin adapter used", async () => {
  for (const code of ["ASSIGNMENT_CAPACITY_FULL", "VERSION_CONFLICT"]) {
    const { run } = admin({ rpc: () => envelope("conflict", code) });
    assert.deepEqual(
      await run("assignments.assign", { id: id(21), expectedVersion: 4, familyId: id(1) }, KEY),
      { state: "conflict", code },
    );
  }
});

test("removing a place sends the assignment and its version", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { version: 3, task_version: 5 }, id(30)),
  });
  assert.deepEqual(await run("assignments.remove", { id: id(30), expectedVersion: 2 }, KEY), {
    state: "success",
    data: { id: id(30), title: "", state: "cancelled", version: 3 },
  });
  assert.equal(fake.rpcCalls[0]?.name, "assignment_remove");
  assert.deepEqual(await run("assignments.remove", { id: "nope", expectedVersion: 2 }, KEY), {
    state: "denied",
  });
});

const CANCELLATION_ROW = (extra: Row = {}) => ({
  request_id: id(40),
  status: "open",
  version: 1,
  task_title: "Sütés",
  ...extra,
});

test("approvals are the cancellation requests of the admin's reach, titled by the task, and a state filter picks their states", async () => {
  const rows = [
    CANCELLATION_ROW(),
    CANCELLATION_ROW({ request_id: id(41), status: "approved", task_title: "Díszítés" }),
    CANCELLATION_ROW({ request_id: id(42), status: "rejected", task_title: null }),
    CANCELLATION_ROW({ request_id: id(43), status: "expired" }),
  ];
  const { fake, run } = admin({ rpc: () => envelope("success", null, { items: rows }) });
  const outcome = await run("approvals.list", {});
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const items = (outcome.data as { items: { title: string; state: string }[] }).items;
  assert.deepEqual(
    items.map((item) => [item.title, item.state]),
    [
      ["Lemondási kérelem – Sütés", "pending"],
      ["Lemondási kérelem – Díszítés", "approved"],
      ["Lemondási kérelem", "rejected"],
    ],
  );
  assert.equal(fake.rpcCalls[0]?.name, "cancellation_list");
  const approved = await run("approvals.list", { state: "approved" });
  assert.equal(
    approved.state === "success" && (approved.data as { items: unknown[] }).items.length,
    1,
  );
  const none = admin({ rpc: () => envelope("success", null, { items: [] }) });
  assert.deepEqual(await none.run("approvals.list", {}), { state: "empty" });
  const denied = admin({ rpc: () => envelope("denied", "authorization_denied") });
  assert.deepEqual(await denied.run("approvals.list", {}), { state: "denied" });
});

test("an approval carries the request's reason and times for the deciding administrator (QA-36-03, QA-36-04)", async () => {
  const rows = [
    CANCELLATION_ROW({
      reason: "Beteg lett a gyerek.",
      created_at: "2026-03-02T08:00:00+00:00",
      task_starts_at: "2026-03-04T08:00:00+00:00",
    }),
    CANCELLATION_ROW({ request_id: id(41), reason: null }),
  ];
  const { run } = admin({ rpc: () => envelope("success", null, { items: rows }) });
  const outcome = await run("approvals.list", {});
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const items = (outcome.data as { items: { approval?: unknown }[] }).items;
  assert.deepEqual(items[0]?.approval, {
    reason: "Beteg lett a gyerek.",
    submittedAt: "2026-03-02T08:00:00+00:00",
    taskStartsAt: "2026-03-04T08:00:00+00:00",
  });
  // No reason given and no times sent: the reason is null and the times are absent, never invented.
  assert.deepEqual(items[1]?.approval, { reason: null });
});

test("an approval row with a malformed reason is a malformed response, not a silent blank", async () => {
  const { run } = admin({
    rpc: () => envelope("success", null, { items: [CANCELLATION_ROW({ reason: 42 })] }),
  });
  await assert.rejects(() => run("approvals.list", {}));
});

test("a decision calls the cancellation decision and a swap is not decided here", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { outcome: "approved" }, id(40)),
  });
  const outcome = await run(
    "approvals.decide",
    { id: id(40), expectedVersion: 1, decision: "approved" },
    KEY,
  );
  assert.deepEqual(outcome, { state: "success", data: { outcome: "approved" } });
  assert.deepEqual(fake.rpcCalls[0], {
    name: "cancellation_decide",
    args: { p_idempotency_key: KEY, p_request_id: id(40), p_approve: true, p_expected_version: 1 },
  });
  const swap = await run(
    "approvals.decide",
    { id: id(40), expectedVersion: 1, decision: "rejected", kind: "swap" },
    KEY,
  );
  assert.deepEqual(swap, { state: "denied" });
  assert.equal(fake.rpcCalls.length, 1);
});

test("a decision reads the outcome from what the admin sent when the key is repeated", async () => {
  const { run } = admin({ rpc: () => envelope("success", "replayed", {}, id(40)) });
  assert.deepEqual(
    await run("approvals.decide", { id: id(40), expectedVersion: 1, decision: "rejected" }, KEY),
    { state: "success", data: { outcome: "rejected" } },
  );
  assert.deepEqual(
    await run("approvals.decide", { id: id(40), expectedVersion: 1, decision: "approved" }, KEY),
    { state: "success", data: { outcome: "approved" } },
  );
});

test("a missing or unknown decision is refused and nothing is sent to the database (fail closed)", async () => {
  for (const decision of [undefined, "", "approve", "Rejected", "later"]) {
    const { fake, run } = admin({
      rpc: () => envelope("success", null, { outcome: "approved" }, id(40)),
    });
    const payload =
      decision === undefined
        ? { id: id(40), expectedVersion: 1 }
        : { id: id(40), expectedVersion: 1, decision };
    assert.deepEqual(await run("approvals.decide", payload, KEY), {
      state: "validation",
      fieldErrors: { decision: "VAL-INVALID" },
      code: "field_invalid",
    });
    assert.equal(fake.rpcCalls.length, 0, String(decision));
  }
});

test("approval refusals keep their states and an invalid request id is denied", async () => {
  for (const [state, code] of [
    ["conflict", "APPROVAL_ALREADY_DECIDED"],
    ["invalidated", "APPROVAL_INVALIDATED"],
    ["conflict", "CANCELLATION_EXPIRED"],
  ] as const) {
    const { run } = admin({ rpc: () => envelope(state, code) });
    assert.deepEqual(
      await run("approvals.decide", { id: id(40), expectedVersion: 1, decision: "approved" }, KEY),
      { state, code },
    );
  }
  const { run } = admin({});
  assert.deepEqual(await run("approvals.decide", { id: "x", expectedVersion: 1 }, KEY), {
    state: "denied",
  });
});

test("the dashboard counts come from the database for the admin's scope", async () => {
  const { run } = admin({
    rpc: () => envelope("success", null, { open_approvals: 3 }),
  });
  assert.deepEqual(await run("dashboard.get"), {
    state: "success",
    data: { scopeId: ORG, openApprovals: 3 },
  });
  const refused = admin({ rpc: () => envelope("denied", "authorization_denied") });
  assert.deepEqual(await refused.run("dashboard.get"), { state: "denied" });
});

test("the reminder setting is read with the two recipient choices and saved by choice", async () => {
  const { fake, run } = admin({
    rpc: (name) =>
      name === "settings_get"
        ? envelope(
            "success",
            null,
            { enabled: true, recipient_scope: "group", threshold: "default", version: 2 },
            id(50),
          )
        : envelope("success", null, { version: 3 }, id(50)),
  });
  const read = await run("settings.get");
  assert.equal(read.state, "success");
  if (read.state === "success") {
    const model = read.data as {
      recipients: unknown[];
      selectedRecipientId: string;
      remindersEnabled: boolean;
      version: number;
    };
    assert.equal(model.recipients.length, 2);
    assert.deepEqual(
      [model.selectedRecipientId, model.remindersEnabled, model.version],
      ["recipient-group", true, 2],
    );
  }
  const saved = await run(
    "settings.save",
    { expectedVersion: 2, recipientId: "recipient-duty", remindersEnabled: "yes" },
    KEY,
  );
  assert.deepEqual(saved, {
    state: "success",
    data: { selectedRecipientId: "recipient-duty", remindersEnabled: true, version: 3 },
  });
  assert.deepEqual(fake.rpcCalls[1]?.args, {
    p_idempotency_key: KEY,
    p_expected_version: 2,
    p_enabled: true,
    p_recipient_scope: "duty",
  });
});

test("an unknown recipient is sent on so the database refuses it, and a stale setting is invalidated", async () => {
  const { fake, run } = admin({ rpc: () => envelope("conflict", "SETTINGS_RECIPIENT_INVALID") });
  assert.deepEqual(
    await run("settings.save", { expectedVersion: 2, recipientId: "recipient-nobody" }, KEY),
    {
      state: "conflict",
      code: "SETTINGS_RECIPIENT_INVALID",
    },
  );
  assert.equal(fake.rpcCalls[0]?.args.p_recipient_scope, "recipient-nobody");
  assert.equal(fake.rpcCalls[0]?.args.p_enabled, false);
  const stale = admin({ rpc: () => envelope("invalidated", "SETTINGS_STALE") });
  assert.deepEqual(
    await stale.run("settings.save", { expectedVersion: 1, recipientId: "recipient-duty" }, KEY),
    {
      state: "invalidated",
      code: "SETTINGS_STALE",
    },
  );
});

const GRANT_ROW = (extra: Row = {}) => ({
  grant_id: id(60),
  subject_id: id(61),
  subject_label: "admin@example.test",
  role: "group_admin",
  scope_type: "group",
  scope_id: id(3),
  scope_label: "Boróka",
  version: 2,
  is_self: false,
  ...extra,
});

test("the grants list shows who holds which role where, with the version the revoke needs", async () => {
  const { run } = admin({
    rpc: () =>
      envelope("success", null, {
        items: [
          GRANT_ROW(),
          GRANT_ROW({
            grant_id: id(62),
            role: "super_admin",
            scope_type: "organization",
            scope_label: null,
            is_self: true,
          }),
          GRANT_ROW({ grant_id: id(63), scope_label: null }),
        ],
      }),
  });
  const outcome = await run("governance.list");
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const grants = (
    outcome.data as { grants: { scopeLabel: string; isSelf: boolean; version: number }[] }
  ).grants;
  assert.deepEqual(
    grants.map((grant) => [grant.scopeLabel, grant.isSelf, grant.version]),
    [
      ["Boróka", false, 2],
      ["Teljes szervezet", true, 2],
      ["Csoport", false, 2],
    ],
  );
});

test("revoking a grant names the affected account and returns the new authorization version", async () => {
  const { fake, run } = admin({
    rpc: (name) =>
      name === "governance_list"
        ? envelope("success", null, { items: [GRANT_ROW()] })
        : envelope("success", null, { authorization_version: 3 }, id(60)),
  });
  assert.deepEqual(await run("governance.update", { id: id(60), expectedVersion: 2 }, KEY), {
    state: "success",
    data: { grantId: id(60), authorizationVersion: 3, invalidatedSubjectId: id(61) },
  });
  assert.deepEqual(fake.rpcCalls[1], {
    name: "governance_revoke",
    args: { p_idempotency_key: KEY, p_grant_id: id(60), p_expected_version: 2 },
  });
  assert.deepEqual(await run("governance.update", { id: "x", expectedVersion: 2 }, KEY), {
    state: "denied",
  });
});

test("the grant refusals keep their codes", async () => {
  for (const [state, code] of [
    ["invalidated", "GRANT_STALE"],
    ["conflict", "GRANT_LAST_SUPER_ADMIN"],
    ["conflict", "GRANT_SELF_LOCKOUT"],
  ] as const) {
    const { run } = admin({
      rpc: (name) =>
        name === "governance_list"
          ? envelope("denied", "authorization_denied")
          : envelope(state, code),
    });
    assert.deepEqual(await run("governance.update", { id: id(60), expectedVersion: 2 }, KEY), {
      state,
      code,
    });
  }
});

test("lifecycle candidates carry their eligibility and a Hungarian blocker line", async () => {
  const { fake, run } = admin({
    rpc: () =>
      envelope("success", null, {
        items: [
          {
            family_id: id(1),
            version: 2,
            display_name: "Régi család",
            archived_at: "x",
            state: "eligible-anonymize",
            blockers: [],
          },
          {
            family_id: id(2),
            version: 1,
            display_name: "Tartott család",
            archived_at: "x",
            state: "blocked",
            blockers: ["hold"],
          },
        ],
      }),
  });
  const outcome = await run("lifecycle.list", { eligibility: "blocked" });
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const candidates = (
    outcome.data as { candidates: { eligibility: string; blockerSummary?: string }[] }
  ).candidates;
  assert.equal(candidates[0]?.eligibility, "eligible-anonymize");
  assert.ok(!("blockerSummary" in (candidates[0] ?? {})));
  assert.equal(candidates[1]?.blockerSummary, "Aktív megőrzési kötelezettség");
  assert.deepEqual(fake.rpcCalls[0]?.args, { p_state: "blocked" });
  const none = admin({ rpc: () => envelope("success", null, { items: [] }) });
  assert.deepEqual(await none.run("lifecycle.list", {}), { state: "empty" });
  assert.deepEqual(none.fake.rpcCalls[0]?.args, { p_state: null });
});

/** The one-family read the run takes the family's current name from (data safety U2, U3). */
const LISTED_FAMILY_NAME = "Kitalált Régi család";
const listedCandidate = () =>
  envelope("success", null, {
    item: { family_id: id(1), version: 2, display_name: LISTED_FAMILY_NAME },
  });
/** Answers the name read with the candidate and the run call with `ran`. */
const lifecycleRpc =
  (ran: () => ReturnType<typeof envelope>) =>
  (name: string): ReturnType<typeof envelope> =>
    name === "lifecycle_candidate" ? listedCandidate() : ran();
const runCalls = (fake: { rpcCalls: { name: string; args: Record<string, unknown> }[] }) =>
  fake.rpcCalls.filter((call) => call.name === "lifecycle_run");

test("running the lifecycle needs the confirmation word and reports what happened", async () => {
  const steps = [{ block: "todo", to_clear: 0, to_flag: 1 }];
  const mapped = [{ block: "todo", toClear: 0, toFlag: 1 }];
  const { fake, run } = admin({
    rpc: lifecycleRpc(() =>
      envelope("success", null, { outcome: "anonymized", audit_event_id: id(70), steps }, id(1)),
    ),
  });
  assert.deepEqual(
    await run("lifecycle.run", { id: id(1), expectedVersion: 2, confirmed: "yes" }, KEY),
    {
      state: "success",
      data: { familyId: id(1), state: "anonymized", auditEvidenceId: id(70), steps: mapped },
    },
  );
  assert.equal(runCalls(fake)[0]?.args.p_confirmed, true);
  await run("lifecycle.run", { id: id(1), expectedVersion: 2 }, KEY);
  assert.equal(runCalls(fake)[1]?.args.p_confirmed, false);
  const deleted = admin({
    rpc: lifecycleRpc(() => envelope("success", null, { outcome: "deleted", steps: [] }, id(1))),
  });
  const result = await deleted.run(
    "lifecycle.run",
    { id: id(1), expectedVersion: 2, confirmed: "yes" },
    KEY,
  );
  assert.deepEqual(result, {
    state: "success",
    data: { familyId: id(1), state: "deleted", auditEvidenceId: "", steps: [] },
  });
  assert.deepEqual(await run("lifecycle.run", { id: "x", expectedVersion: 2 }, KEY), {
    state: "denied",
  });
});

test("lifecycle refusals keep their codes", async () => {
  for (const [state, code] of [
    ["invalidated", "LIFECYCLE_STALE"],
    ["conflict", "LIFECYCLE_BLOCKED"],
    ["conflict", "LIFECYCLE_CONFIRMATION_REQUIRED"],
  ] as const) {
    const { run } = admin({ rpc: lifecycleRpc(() => envelope(state, code)) });
    assert.deepEqual(
      await run("lifecycle.run", { id: id(1), expectedVersion: 1, confirmed: "yes" }, KEY),
      { state, code },
    );
  }
});

test("the lifecycle run sends the key's check value and the current name's fingerprint, never the key (data safety U2, BR3.1)", async () => {
  const { fake, run } = admin({
    rpc: lifecycleRpc(() => envelope("success", null, { outcome: "deleted", steps: [] }, id(1))),
  });
  await run("lifecycle.run", { id: id(1), expectedVersion: 2, confirmed: "yes" }, KEY);
  const key = testKey();
  assert.ok(key.ok);
  const args = runCalls(fake)[0]?.args;
  assert.equal(args?.p_check_value, keyCheckValue(key.key));
  assert.equal(args?.p_current_fingerprint, familyFingerprint(key.key, LISTED_FAMILY_NAME));
  const sent = JSON.stringify(fake.rpcCalls);
  assert.equal(sent.includes(TEST_KEY_HEX), false, "the key never reaches the database");
  assert.equal(JSON.stringify(args).includes(LISTED_FAMILY_NAME), false, "nor the name");
});

test("the lifecycle run sends the outcome the screen showed, and none when the caller names none (data safety U3, BR5.3)", async () => {
  const { fake, run } = admin({
    rpc: lifecycleRpc(() => envelope("success", null, { outcome: "deleted", steps: [] }, id(1))),
  });
  await run(
    "lifecycle.run",
    { id: id(1), expectedVersion: 2, confirmed: "yes", expectedOutcome: "deleted" },
    KEY,
  );
  await run("lifecycle.run", { id: id(1), expectedVersion: 2, confirmed: "yes" }, KEY);
  assert.equal(runCalls(fake)[0]?.args.p_expected_outcome, "deleted");
  assert.equal(runCalls(fake)[1]?.args.p_expected_outcome, null);
});

test("an outcome word the database does not know is refused before anything is called", async () => {
  const { fake, run } = admin({ rpc: lifecycleRpc(() => envelope("success")) });
  const outcome = await run(
    "lifecycle.run",
    { id: id(1), expectedVersion: 2, confirmed: "yes", expectedOutcome: "eligible-delete" },
    KEY,
  );
  assert.equal(outcome.state, "validation");
  assert.equal(fake.rpcCalls.length, 0);
});

test("a changed outcome is refused with a code that names what the run would have done", async () => {
  for (const actual of ["deleted", "anonymized"] as const) {
    const { run } = admin({
      rpc: lifecycleRpc(() =>
        envelope("conflict", "LIFECYCLE_OUTCOME_CHANGED", {
          expected_outcome: actual === "deleted" ? "anonymized" : "deleted",
          actual_outcome: actual,
        }),
      ),
    });
    assert.deepEqual(
      await run(
        "lifecycle.run",
        { id: id(1), expectedVersion: 2, confirmed: "yes", expectedOutcome: "deleted" },
        KEY,
      ),
      { state: "conflict", code: `LIFECYCLE_OUTCOME_CHANGED_${actual.toUpperCase()}` },
    );
  }
  const unnamed = admin({
    rpc: lifecycleRpc(() => envelope("conflict", "LIFECYCLE_OUTCOME_CHANGED")),
  });
  assert.deepEqual(
    await unnamed.run("lifecycle.run", { id: id(1), expectedVersion: 2, confirmed: "yes" }, KEY),
    { state: "conflict", code: "LIFECYCLE_OUTCOME_CHANGED" },
  );
});

test("the run reads the family's name with the one-family read, never the whole list (data safety U3, NFR6.2)", async () => {
  const { fake, run } = admin({
    rpc: lifecycleRpc(() => envelope("success", null, { outcome: "deleted", steps: [] }, id(1))),
  });
  await run("lifecycle.run", { id: id(1), expectedVersion: 2, confirmed: "yes" }, KEY);
  const names = fake.rpcCalls.map((call) => call.name);
  assert.deepEqual(names, ["lifecycle_candidate", "lifecycle_run"]);
  assert.deepEqual(fake.rpcCalls[0]?.args, { p_family_id: id(1) });
});

test("without a usable fingerprint key the lifecycle run calls nothing and answers FINGERPRINT_KEY_MISSING (BR3.2)", async () => {
  for (const value of [undefined, "", "abc", `${TEST_KEY_HEX}0`, TEST_KEY_HEX.slice(1)]) {
    const { fake, run } = admin(
      { rpc: lifecycleRpc(() => envelope("success", null, { outcome: "deleted", steps: [] })) },
      () => readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: value }),
    );
    const outcome = await run(
      "lifecycle.run",
      { id: id(1), expectedVersion: 2, confirmed: "yes" },
      KEY,
    );
    assert.deepEqual(outcome, { state: "conflict", code: "FINGERPRINT_KEY_MISSING" });
    assert.equal(fake.rpcCalls.length, 0, "nothing is called");
  }
});

test("the lifecycle run keeps the database's key mismatch and refuses a family the list no longer shows", async () => {
  const mismatch = admin({
    rpc: lifecycleRpc(() => envelope("conflict", "FINGERPRINT_KEY_MISMATCH")),
  });
  assert.deepEqual(
    await mismatch.run("lifecycle.run", { id: id(1), expectedVersion: 2, confirmed: "yes" }, KEY),
    { state: "conflict", code: "FINGERPRINT_KEY_MISMATCH" },
  );
  const gone = admin({
    rpc: (name: string) =>
      name === "lifecycle_candidate"
        ? envelope("success", null, { item: null })
        : envelope("success"),
  });
  assert.deepEqual(
    await gone.run("lifecycle.run", { id: id(9), expectedVersion: 2, confirmed: "yes" }, KEY),
    { state: "invalidated", code: "LIFECYCLE_STALE" },
  );
  // QA-36-06: the family is gone, so the run is only asked whether this request already ran; with no current name it
  // carries no fingerprint, so the database cannot change anything for it.
  assert.equal(runCalls(gone.fake).length, 1);
  assert.equal(runCalls(gone.fake)[0]?.args.p_current_fingerprint, null);
  const denied = admin({ rpc: () => envelope("denied", "AUTHORIZATION_DENIED") });
  assert.equal(
    (await denied.run("lifecycle.run", { id: id(1), expectedVersion: 2, confirmed: "yes" }, KEY))
      .state,
    "denied",
  );
  assert.equal(runCalls(denied.fake).length, 0);
});

test("a repeat of a run that already removed the family answers with the stored outcome, marked as replayed (QA-36-06)", async () => {
  const gone = (answer: () => ReturnType<typeof envelope>) =>
    admin({
      rpc: (name: string) =>
        name === "lifecycle_candidate" ? envelope("success", null, { item: null }) : answer(),
    });
  const deleted = gone(() =>
    envelope(
      "success",
      "replayed",
      { outcome: "deleted", audit_event_id: id(71), steps: [] },
      id(9),
    ),
  );
  assert.deepEqual(
    await deleted.run("lifecycle.run", { id: id(9), expectedVersion: 2, confirmed: "yes" }, KEY),
    {
      state: "success",
      data: {
        familyId: id(9),
        state: "deleted",
        auditEvidenceId: id(71),
        steps: [],
        replayed: true,
      },
    },
  );
  const anonymized = gone(() =>
    envelope("success", "replayed", { outcome: "anonymized", steps: [] }, id(9)),
  );
  const repeat = await anonymized.run(
    "lifecycle.run",
    { id: id(9), expectedVersion: 2, confirmed: "yes" },
    KEY,
  );
  assert.equal(
    repeat.state === "success" && (repeat.data as { state: string }).state,
    "anonymized",
  );
  // Not a repeat: whatever the database refuses with, the screen hears the list changed.
  for (const answer of [
    () => envelope("validation", "family_not_found"),
    () => envelope("conflict", "LIFECYCLE_BLOCKED"),
    () => envelope("success", null, { outcome: "deleted", steps: [] }),
  ]) {
    assert.deepEqual(
      await gone(answer).run(
        "lifecycle.run",
        { id: id(9), expectedVersion: 2, confirmed: "yes" },
        KEY,
      ),
      { state: "invalidated", code: "LIFECYCLE_STALE" },
    );
  }
  // A run on a listed family that the database answers as a repeat is marked too.
  const listed = admin({
    rpc: lifecycleRpc(() =>
      envelope("success", "replayed", { outcome: "deleted", steps: [] }, id(1)),
    ),
  });
  const listedRepeat = await listed.run(
    "lifecycle.run",
    { id: id(1), expectedVersion: 2, confirmed: "yes" },
    KEY,
  );
  assert.equal(
    listedRepeat.state === "success" && (listedRepeat.data as { replayed?: boolean }).replayed,
    true,
  );
});

test("an operation the adapter does not know is answered with denied and no call", async () => {
  const { fake, run } = admin({});
  assert.deepEqual(await run("nonsense.operation" as never, {}), { state: "denied" });
  assert.equal(fake.rpcCalls.length, 0);
});

test("the reminder operations and the family name list are answered by the database", () => {
  for (const operation of ["families.names", "reminders.list", "reminders.retry"] as const) {
    assert.ok(DATABASE_ADMIN_OPERATIONS.includes(operation), operation);
  }
});

test("the admin use cases that change assignments are listed for U4", () => {
  assert.deepEqual(
    [...ADMIN_NOTIFICATION_USE_CASES],
    ["assignment.assign", "assignment.remove", "task.save", "family.archive"],
  );
});

test("swaps are listed with both families and duties, and an applied swap that can no longer be reversed says so", async () => {
  const swap = (extra: Row = {}) => ({
    request_id: id(50),
    status: "applied",
    version: 3,
    can_reverse: true,
    source_family_name: "Fenyő család",
    source_task_title: "Sütés",
    target_family_name: "Bükk család",
    target_task_title: "Takarítás",
    ...extra,
  });
  const { fake, run } = admin({
    rpc: () =>
      envelope("success", null, {
        items: [
          swap(),
          swap({ request_id: id(51), can_reverse: false }),
          swap({ request_id: id(52), status: "open" }),
        ],
      }),
  });
  const outcome = await run("swaps.list", { schoolYearId: id(9) });
  assert.equal(outcome.state, "success");
  if (outcome.state !== "success") return;
  const items = (outcome.data as { items: { title: string; state: string; version: number }[] })
    .items;
  assert.deepEqual(
    items.map((item) => [item.state, item.version]),
    [
      ["applied", 3],
      ["applied-final", 3],
      ["pending", 3],
    ],
  );
  assert.equal(items[0]?.title, "Fenyő család: Sütés ↔ Bükk család: Takarítás");
  assert.deepEqual(fake.rpcCalls[0], { name: "swap_list", args: { p_school_year_id: id(9) } });
  const none = admin({ rpc: () => envelope("success", null, { items: [] }) });
  assert.deepEqual(await none.run("swaps.list", {}), { state: "empty" });
  const denied = admin({ rpc: () => envelope("denied", "authorization_denied") });
  assert.deepEqual(await denied.run("swaps.list", {}), { state: "denied" });
});

test("a swap is reversed by its request id and version, and refusals keep their states", async () => {
  const { fake, run } = admin({ rpc: () => envelope("success", null, {}, id(50)) });
  const done = await run("swaps.reverse", { id: id(50), expectedVersion: 3 }, KEY);
  assert.deepEqual(done, {
    state: "success",
    data: { id: id(50), title: "", state: "reversed", version: 4 },
  });
  assert.deepEqual(fake.rpcCalls[0], {
    name: "swap_reverse",
    args: { p_idempotency_key: KEY, p_request_id: id(50), p_expected_version: 3 },
  });
  assert.deepEqual(await run("swaps.reverse", { id: "x", expectedVersion: 3 }, KEY), {
    state: "denied",
  });
  for (const [state, code] of [
    ["conflict", "SWAP_CHANGED_SINCE"],
    ["conflict", "SWAP_NOT_APPLIED"],
    ["invalidated", "REQUEST_VERSION_STALE"],
  ] as const) {
    const refusal = admin({ rpc: () => envelope(state, code) });
    assert.deepEqual(await refusal.run("swaps.reverse", { id: id(50), expectedVersion: 3 }, KEY), {
      state,
      code,
    });
  }
});

test("a duty is reassigned with the version of its place and the new family, and a missing family is refused", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { assignment_version: 5 }, id(60)),
  });
  const done = await run(
    "duties.reassign",
    { id: id(61), expectedVersion: 4, familyId: id(2) },
    KEY,
  );
  assert.deepEqual(done, {
    state: "success",
    data: { id: id(61), title: "", state: "assigned", version: 5 },
  });
  assert.deepEqual(fake.rpcCalls[0], {
    name: "duty_reassign",
    args: { p_idempotency_key: KEY, p_duty_id: id(61), p_expected_version: 4, p_family_id: id(2) },
  });
  assert.deepEqual(await run("duties.reassign", { id: id(61), expectedVersion: 4 }, KEY), {
    state: "validation",
    fieldErrors: { familyId: "VAL-REQUIRED" },
    code: "field_invalid",
  });
  assert.deepEqual(
    await run("duties.reassign", { id: "x", expectedVersion: 4, familyId: id(2) }, KEY),
    { state: "denied" },
  );
  const refusal = admin({ rpc: () => envelope("conflict", "DUTY_HAS_SEVERAL_PLACES") });
  assert.deepEqual(
    await refusal.run("duties.reassign", { id: id(61), expectedVersion: 4, familyId: id(2) }, KEY),
    { state: "conflict", code: "DUTY_HAS_SEVERAL_PLACES" },
  );
});
