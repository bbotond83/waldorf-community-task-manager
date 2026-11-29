import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import { buildSeedPlan, type SeedPlan } from "../../scripts/db/seed/index.ts";
import { DATASET, datasetTask, loadDataset } from "./dataset.ts";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  nextKey,
  openDirectoryDatabase,
  FAMILY_1,
  FAMILY_2,
  ORGANIZATION,
  PARENT_F1,
  PARENT_F2,
  seedDirectoryWorld,
  SUPER_ADMIN,
} from "./directory-support.ts";
import {
  ensureAccount,
  lockSchemas,
  openDatabase,
  prepareSchema,
  report,
  useSchema,
} from "./stack-support.ts";
import {
  placeRow,
  requestRow,
  requestVersion,
  setStart,
  swapCalls,
  type Result,
} from "./swaps-support.ts";
import {
  FUTURE_WEEKEND_PICKS,
  prepareSwapTimingYear,
  schoolYearState,
} from "./swaps-timing-year.ts";

const TYPICAL = { read: 300, action: 500 } as const;
const CEILING_MS = 1500;
const RUNS = 5;
const HISTORY = 200;

/**
 * Timings of the swap reads, one accepted swap and the daily expiry check on the 150-family data set with 200 ended
 * change requests on top (NFR4.3, NFR4.7): the median of five warm runs after one warm-up is reported against the typical
 * target, and any run above the 1500 ms ceiling fails.
 */
for (const schema of DIRECTORY_SCHEMAS) {
  describe(`swap timings in ${schema}`, () => {
    let db: pg.Client;
    let placeOne = "";
    let placeTwo = "";

    before(async () => {
      db = await openDirectoryDatabase(schema);
      await seedDirectoryWorld(db, schema);
      await loadDataset(db);
      // The data set replaces the world's places: the two families sign up for one dataset task each.
      await db.query("delete from assignments where family_id = any($1)", [[FAMILY_1, FAMILY_2]]);
      for (const [account, task, slot] of [
        [PARENT_F1, datasetTask(0), "one"],
        [PARENT_F2, datasetTask(1), "two"],
      ] as const) {
        const taskVersion = (await db.query("select version from tasks where id = $1", [task]))
          .rows[0].version;
        const signed = await callFunction(db, schema, account, "duty_sign_up($1, $2, $3)", [
          nextKey("su"),
          task,
          taskVersion,
        ]);
        assert.equal(signed.state, "success", JSON.stringify(signed));
        if (slot === "one") placeOne = String(signed.reference);
        else placeTwo = String(signed.reference);
      }
      // 200 ended requests in every ended status, each on its own dataset place and task.
      const ended: [string, string][] = [
        ["approved", ""],
        ["rejected", "administrator_rejected"],
        ["withdrawn", "withdrawn_by_requester"],
        ["expired", "duty_started"],
        ["cancelled", "duty_reassigned"],
      ];
      for (let index = 0; index < HISTORY; index += 1) {
        const [status, reason] = ended[index % ended.length]!;
        await db.query(
          `insert into change_requests (organization_id, assignment_id, kind, status, ended_reason, reason, source_task_id, source_assignment_version, decided_at)
           select $1, a.id, 'cancellation', $2, nullif($3, ''), 'Régi kérelem', a.task_id, a.version,
                  case when $2 = 'approved' or $3 = 'administrator_rejected' then now() end
             from (select id, task_id, version from assignments where source = 'admin_assign' order by id offset $4 limit 1) a`,
          [ORGANIZATION, status, reason, index],
        );
      }
      await db.query("analyze");
    });
    after(async () => {
      await db.end();
    });

    const fn = (account: string, sql: string, values: unknown[] = []) =>
      callFunction(db, schema, account, sql, values);

    /** Median of several runs of one call, in milliseconds; the call returns the time it wants measured. */
    async function timed(
      label: string,
      typical: number,
      work: () => Promise<number>,
    ): Promise<void> {
      await work();
      const times: number[] = [];
      for (let run = 0; run < RUNS; run += 1) times.push(await work());
      times.sort((a, b) => a - b);
      const median = times[Math.floor(RUNS / 2)]!;
      report(
        `${label} in ${schema}: median ${median.toFixed(1)} ms, worst ${times[RUNS - 1]!.toFixed(1)} ms (typical target ${typical} ms, fails above ${CEILING_MS} ms)`,
      );
      assert.ok(times[RUNS - 1]! < CEILING_MS, `${label}: ${times[RUNS - 1]!.toFixed(0)} ms`);
    }
    const whole = (work: () => Promise<unknown>) => async () => {
      const started = performance.now();
      await work();
      return performance.now() - started;
    };
    const version = async (id: string) =>
      (await db.query("select version from assignments where id = $1", [id])).rows[0]
        .version as number;

    it("holds the data set and the history of the stated size", async () => {
      assert.equal(DATASET.families, 150);
      const row = (
        await db.query(
          "select count(*)::int as n from change_requests where reason = 'Régi kérelem'",
        )
      ).rows[0];
      assert.equal(row.n, HISTORY);
    });

    it("reads the partner list, the family's requests and the administrators' lists within the read targets", async () => {
      await timed(
        "swap partner list",
        TYPICAL.read,
        whole(() => fn(PARENT_F1, "swap_candidates($1)", [placeOne])),
      );
      await timed(
        "family requests",
        TYPICAL.read,
        whole(() => fn(PARENT_F1, "swap_incoming()")),
      );
      await timed(
        "administrator swap list",
        TYPICAL.read,
        whole(() => fn(SUPER_ADMIN, "swap_list()")),
      );
      await timed(
        "cancellation list",
        TYPICAL.read,
        whole(() => fn(SUPER_ADMIN, "cancellation_list()")),
      );
    });

    it("accepts a swap within the action target and runs the daily check within its ceiling", async () => {
      await timed("swap acceptance", TYPICAL.action, async () => {
        const made = await fn(PARENT_F1, "swap_request($1, $2, $3, $4, $5, 'Idő')", [
          nextKey("sw"),
          placeOne,
          await version(placeOne),
          placeTwo,
          await version(placeTwo),
        ]);
        assert.equal(made.state, "success", JSON.stringify(made));
        const started = performance.now();
        const done = await fn(PARENT_F2, "swap_respond($1, $2, true, 1)", [
          nextKey("rs"),
          made.reference,
        ]);
        const elapsed = performance.now() - started;
        assert.equal(done.state, "success", JSON.stringify(done));
        // Undo with the administrator's reversal so every run starts from the same places.
        const reversed = await fn(SUPER_ADMIN, "swap_reverse($1, $2, $3)", [
          nextKey("rv"),
          made.reference,
          Number(
            (await db.query("select version from change_requests where id = $1", [made.reference]))
              .rows[0].version,
          ),
        ]);
        assert.equal(reversed.state, "success", JSON.stringify(reversed));
        return elapsed;
      });
      await timed(
        "daily swap expiry check",
        TYPICAL.read,
        whole(() => db.query("select dutychanges_swap_expiry_check(now())")),
      );
    });
  });
}

/** NFR9.1 and NFR9.2: the limit every measured run on the large seed must stay under. */
const LARGE_LIMIT_MS = 2000;
const LARGE_SCHEMA = "worker_1";
const PARTNER_RANGE_DAYS = 56;

/** NFR9.3: the limit for each run of the daily expiry check, and the overdue requests it must end in the first run. */
const DAILY_CHECK_LIMIT_MS = 5000;
const OVERDUE_SWAPS = 50;
const OVERDUE_CANCELLATIONS = 50;

/** A place of a duty that no open request touches, used to invent an overdue request. */
interface FreePlace {
  id: string;
  taskId: string;
  familyId: string;
}

/** The picked rota duty the commands act on, and the other family's place it is swapped with. */
interface PickedSwap {
  rotaWeekId: string;
  slot: string;
  slotPlaceId: string;
  weekendFamilyId: string;
  dutyId: string;
  placeId: string;
  familyId: string;
  targetPlaceId: string;
  targetFamilyId: string;
}

/**
 * The speed limits of the swap requirements (NFR9.1 to NFR9.3) on the large seed with its published rota year and its
 * 200 past change requests, in a worker copy only. The accept, the reversal, the reassignment and the approved
 * cancellation act on a rota week that carries a weekend pick, and each run checks that the pick moved or was released
 * (a rejected cancellation checks that it stayed). For the commands and reads, after one warm-up, every one of the five
 * measured runs must stay under the limit; set-up and undo are not timed. The daily check is timed last, because it
 * changes the data: one run over the overdue requests and a second run the same day, with no warm-up.
 */
describe(`swap timings on the large seed in ${LARGE_SCHEMA}`, () => {
  let db: pg.Client;
  let plan: SeedPlan;
  let calls: ReturnType<typeof swapCalls>;
  let superAdmin = "";
  let picked: PickedSwap;
  let changeRequestsAtStart = 0;

  before(async () => {
    db = await openDatabase();
    await lockSchemas(db, [LARGE_SCHEMA]);
    await prepareSchema(db, LARGE_SCHEMA);
    await seedSchema(
      { ...defaultSeedDeps(), log: () => undefined },
      { schema: LARGE_SCHEMA, size: "large" },
    );
    await useSchema(db, LARGE_SCHEMA);
    await prepareSwapTimingYear(db, report);
    plan = buildSeedPlan(LARGE_SCHEMA, "large");
    // The seeded accounts get a sign-in session, so the functions can be called as them.
    for (const account of plan.accounts) {
      await ensureAccount(db, {
        id: account.id,
        organization: plan.organization.id,
        email: account.email,
      });
    }
    await db.query("analyze");
    changeRequestsAtStart = await count("select count(*) from change_requests");
    calls = swapCalls(db, LARGE_SCHEMA);
    superAdmin = plan.accounts.find((account) => account.role === "super_admin")!.id;
    picked = await findPickedSwap();
  });
  after(async () => {
    await db?.end();
  });

  const count = async (sql: string, values: unknown[] = []) =>
    Number((await db.query(sql, values)).rows[0].count);

  const parentOf = (familyId: string) =>
    plan.accounts.find((account) => account.role === "parent" && account.scopeId === familyId)!.id;

  const succeeded = (result: Result) => {
    assert.equal(result.state, "success", JSON.stringify(result));
    return result;
  };

  const candidates = async (from: string | null = null, to: string | null = null) => {
    const result = await calls.candidates(parentOf(picked.familyId), picked.placeId, from, to);
    succeeded(result);
    return (result as unknown as { items: { assignment_id: string }[] }).items;
  };

  const propose = async () =>
    String(
      succeeded(
        await calls.request(parentOf(picked.familyId), picked.placeId, picked.targetPlaceId),
      ).reference,
    );

  const accept = async (id: string) => {
    const result = succeeded(await calls.respond(parentOf(picked.targetFamilyId), id, true));
    assert.equal((result as unknown as { outcome: string }).outcome, "applied");
  };

  const reverse = async (id: string) => succeeded(await calls.reverse(superAdmin, id));

  const reassign = async (familyId: string) => {
    const place = await placeRow(db, picked.placeId);
    succeeded(await calls.reassign(superAdmin, picked.dutyId, place.version, familyId));
  };

  /** The pick of the chosen rota week, with the family and the source of the weekend place it points to. */
  const pickState = async () =>
    (
      await db.query(
        `select a.family_id, a.source
           from weekend_picks pk
           join tasks t on t.origin_kind = 'weekend_slot' and t.origin_id = pk.weekend_slot_id
           join assignments a on a.task_id = t.id and a.status <> 'removed'
          where pk.rota_week_id = $1`,
        [picked.rotaWeekId],
      )
    ).rows as { family_id: string; source: string }[];

  const assertPickWith = async (familyId: string) =>
    assert.deepEqual(await pickState(), [{ family_id: familyId, source: "weekend_pick" }]);

  const assertPickReleased = async () => {
    assert.deepEqual(await pickState(), []);
    const slot = await placeRow(db, picked.slotPlaceId);
    assert.equal(slot.family_id, picked.weekendFamilyId);
  };

  /**
   * The first future picked rota week whose duty can really be swapped with another family's place and handed to that
   * family, tried through the commands themselves and undone again. The other family is never the weekend family of the
   * week, so the pick has to move with the duty.
   */
  async function findPickedSwap(): Promise<PickedSwap> {
    const weeks = (
      await db.query(
        `select w.id as "rotaWeekId", s.slot, sa.id as "slotPlaceId", ww.family_id as "weekendFamilyId",
                t.id as "dutyId", a.id as "placeId", a.family_id as "familyId"
           from weekend_picks pk
           join rota_weeks w on w.id = pk.rota_week_id
           join weekend_slots s on s.id = pk.weekend_slot_id
           join rota_weeks ww on ww.id = s.weekend_week_id
           join tasks st on st.origin_kind = 'weekend_slot' and st.origin_id = s.id
           join assignments sa on sa.task_id = st.id and sa.status <> 'removed'
           join tasks t on t.origin_kind = 'rota_week' and t.origin_id = w.id
           join assignments a on a.task_id = t.id and a.status = 'active' and a.family_id = w.family_id
          where t.starts_at > now()
          order by w.week_start, w.id`,
      )
    ).rows as Omit<PickedSwap, "targetPlaceId" | "targetFamilyId">[];
    for (const week of weeks) {
      picked = { ...week, targetPlaceId: "", targetFamilyId: "" };
      for (const candidate of await candidates()) {
        const target = await placeRow(db, candidate.assignment_id);
        if (target.family_id === week.weekendFamilyId) continue;
        picked = { ...week, targetPlaceId: target.id, targetFamilyId: target.family_id };
        const made = await calls.request(parentOf(week.familyId), week.placeId, target.id);
        if (made.state !== "success") continue;
        const id = String(made.reference);
        const answered = await calls.respond(parentOf(target.family_id), id, true);
        if (answered.state !== "success") {
          succeeded(await calls.withdraw(parentOf(week.familyId), id));
          continue;
        }
        await reverse(id);
        const place = await placeRow(db, week.placeId);
        const handed = await calls.reassign(
          superAdmin,
          week.dutyId,
          place.version,
          target.family_id,
        );
        if (handed.state !== "success") continue;
        await reassign(week.familyId);
        await assertPickWith(week.familyId);
        return picked;
      }
    }
    assert.fail(
      `the large seed has no picked rota week that can be swapped (${weeks.length} tried)`,
    );
  }

  /**
   * One warm-up and five measured runs. `prepare` and `undo` are outside the clock; `act` is the one call that is timed
   * and `check` looks at what it did. Every measured run must stay under the limit; the median and worst are reported.
   */
  async function measure<Prepared, Done>(
    label: string,
    steps: {
      prepare: () => Promise<Prepared>;
      act: (prepared: Prepared) => Promise<Done>;
      check: (done: Done, prepared: Prepared) => Promise<void>;
      undo: (prepared: Prepared) => Promise<unknown>;
    },
  ): Promise<void> {
    const times: number[] = [];
    for (let run = 0; run <= RUNS; run += 1) {
      const prepared = await steps.prepare();
      const started = performance.now();
      const done = await steps.act(prepared);
      const elapsed = performance.now() - started;
      await steps.check(done, prepared);
      await steps.undo(prepared);
      if (run > 0) times.push(elapsed);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(RUNS / 2)]!;
    const worst = times[RUNS - 1]!;
    report(
      `${label} on the large seed in ${LARGE_SCHEMA}: median ${median.toFixed(1)} ms, worst ${worst.toFixed(1)} ms (${RUNS} runs, each must be under ${LARGE_LIMIT_MS} ms)`,
    );
    assert.equal(times.length, RUNS);
    assert.ok(worst < LARGE_LIMIT_MS, `${label}: ${worst.toFixed(0)} ms`);
  }

  const nothing = async () => undefined;

  it("holds the published rota year, the weekend picks and at least 200 change requests", async () => {
    assert.equal(
      await count("select count(*) from rota_plans where status = 'published'"),
      1,
      "the rota year is published",
    );
    const year = await schoolYearState(db);
    assert.ok(year.containsToday, "the school year of the checks is running");
    assert.ok(year.futurePicks >= FUTURE_WEEKEND_PICKS, `${year.futurePicks} weekend picks ahead`);
    const picks = await count("select count(*) from weekend_picks");
    assert.ok(changeRequestsAtStart >= HISTORY, `${changeRequestsAtStart} change requests`);
    report(
      `large seed in ${LARGE_SCHEMA}: ${changeRequestsAtStart} change requests, ${picks} weekend picks, ${await count("select count(*) from assignments where status <> 'removed'")} places`,
    );
  });

  it("lists swap partners with and without a date range under the limit (NFR9.1)", async () => {
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    for (const [label, from, to] of [
      ["swap partner list without dates", null, null],
      ["swap partner list with a date range", day(0), day(PARTNER_RANGE_DAYS)],
    ] as const) {
      let entries = 0;
      await measure(label, {
        prepare: nothing,
        act: () => candidates(from, to),
        check: async (items) => {
          assert.ok(items.length > 0, `${label}: the list has entries`);
          entries = items.length;
        },
        undo: nothing,
      });
      report(`${label}: ${entries} entries`);
    }
  });

  it("proposes a swap under the limit (NFR9.2)", async () => {
    let id = "";
    await measure("propose a swap", {
      prepare: nothing,
      act: async () => (id = await propose()),
      check: async () => {
        assert.equal((await placeRow(db, picked.placeId)).status, "swap_pending");
      },
      undo: async () => succeeded(await calls.withdraw(parentOf(picked.familyId), id)),
    });
  });

  it("accepts a swap of a picked rota week under the limit and moves the pick (NFR9.2)", async () => {
    await measure("accept a swap with a weekend pick", {
      prepare: async () => {
        await assertPickWith(picked.familyId);
        const id = await propose();
        return { id, version: await requestVersion(db, id) };
      },
      act: async ({ id, version }) =>
        calls.respond(parentOf(picked.targetFamilyId), id, true, version),
      check: async (result) => {
        succeeded(result);
        assert.equal((result as unknown as { outcome: string }).outcome, "applied");
        assert.equal((await placeRow(db, picked.placeId)).family_id, picked.targetFamilyId);
        await assertPickWith(picked.targetFamilyId);
      },
      undo: ({ id }) => reverse(id),
    });
    await assertPickWith(picked.familyId);
  });

  it("reverses a swap of a picked rota week under the limit and moves the pick back (NFR9.2)", async () => {
    await measure("reverse a swap with a weekend pick", {
      prepare: async () => {
        const id = await propose();
        await accept(id);
        await assertPickWith(picked.targetFamilyId);
        return { id, version: await requestVersion(db, id) };
      },
      act: ({ id, version }) => calls.reverse(superAdmin, id, version),
      check: async (result) => {
        succeeded(result);
        assert.equal((await placeRow(db, picked.placeId)).family_id, picked.familyId);
        await assertPickWith(picked.familyId);
      },
      undo: nothing,
    });
  });

  it("reassigns a picked rota week under the limit and moves the pick (NFR9.2)", async () => {
    await measure("reassign a duty with a weekend pick", {
      prepare: async () => {
        await assertPickWith(picked.familyId);
        return (await placeRow(db, picked.placeId)).version;
      },
      act: (version) => calls.reassign(superAdmin, picked.dutyId, version, picked.targetFamilyId),
      check: async (result) => {
        succeeded(result);
        await assertPickWith(picked.targetFamilyId);
      },
      undo: () => reassign(picked.familyId),
    });
    await assertPickWith(picked.familyId);
  });

  it("rejects a cancellation of a picked rota week under the limit and keeps the pick (NFR9.2)", async () => {
    await measure("reject a cancellation with a weekend pick", {
      prepare: async () => {
        await assertPickWith(picked.familyId);
        const made = succeeded(await calls.cancel(parentOf(picked.familyId), picked.placeId));
        const id = String(made.reference);
        return { id, version: await requestVersion(db, id) };
      },
      act: ({ id, version }) => calls.decide(superAdmin, id, false, version),
      check: async (result, { id }) => {
        succeeded(result);
        assert.equal((result as unknown as { outcome: string }).outcome, "rejected");
        const request = await requestRow(db, id);
        assert.deepEqual(
          [request.status, request.ended_reason],
          ["rejected", "administrator_rejected"],
        );
        const place = await placeRow(db, picked.placeId);
        assert.deepEqual([place.status, place.family_id], ["active", picked.familyId]);
        await assertPickWith(picked.familyId);
      },
      undo: nothing,
    });
  });

  it("approves a cancellation of a picked rota week under the limit and releases the pick (NFR9.2)", async () => {
    const dutyVersion = async () =>
      Number(
        (await db.query("select version from tasks where id = $1", [picked.dutyId])).rows[0]
          .version,
      );
    // The cancelled week is left without a family: it is filled again (which adds a new place) and the family picks the
    // same weekend slot again, so every run starts from a picked week.
    const restore = async () => {
      succeeded(
        await calls.reassign(superAdmin, picked.dutyId, await dutyVersion(), picked.familyId),
      );
      picked.placeId = String(
        (
          await db.query("select id from assignments where task_id = $1 and status <> 'removed'", [
            picked.dutyId,
          ])
        ).rows[0].id,
      );
      const slot = await placeRow(db, picked.slotPlaceId);
      succeeded(
        await calls.fn(parentOf(picked.familyId), "weekend_pick_set($1, $2, $3, $4)", [
          nextKey("pk"),
          picked.rotaWeekId,
          picked.slot,
          slot.version,
        ]),
      );
    };
    await measure("approve a cancellation with a weekend pick", {
      prepare: async () => {
        await assertPickWith(picked.familyId);
        const made = succeeded(await calls.cancel(parentOf(picked.familyId), picked.placeId));
        const id = String(made.reference);
        return { id, version: await requestVersion(db, id) };
      },
      act: ({ id, version }) => calls.decide(superAdmin, id, true, version),
      check: async (result) => {
        succeeded(result);
        assert.equal((result as unknown as { outcome: string }).outcome, "approved");
        await assertPickReleased();
      },
      undo: restore,
    });
  });

  /** One active place per duty, on duties no open request touches; weekend slot duties cannot be in a request. */
  const freePlaces = async () =>
    (
      await db.query(
        `select distinct on (a.task_id) a.id, a.task_id as "taskId", a.family_id as "familyId"
           from assignments a
           join tasks t on t.id = a.task_id
          where a.status = 'active' and t.origin_kind is distinct from 'weekend_slot'
            and not exists (
              select 1 from change_requests r
               where r.status = 'open' and a.task_id in (r.source_task_id, r.target_task_id))
          order by a.task_id, a.id`,
      )
    ).rows as FreePlace[];

  /**
   * Invents the overdue requests as the schema owner, in this worker copy only: the places wait in a pending state, the
   * requests are open, and only then do their duties move into the past. Returns the request and place ids.
   */
  async function inventOverdueRequests() {
    const places = await freePlaces();
    const needed = OVERDUE_SWAPS * 2 + OVERDUE_CANCELLATIONS;
    assert.ok(places.length >= needed, `${places.length} free duties, ${needed} needed`);
    const queue = [...places];
    const take = (otherThanFamily?: string) => {
      const index = queue.findIndex((place) => place.familyId !== otherThanFamily);
      assert.ok(index >= 0, "the large seed has no free place of another family");
      return queue.splice(index, 1)[0]!;
    };
    const requestIds: string[] = [];
    const used: FreePlace[] = [];
    for (let index = 0; index < OVERDUE_SWAPS + OVERDUE_CANCELLATIONS; index += 1) {
      const kind = index < OVERDUE_SWAPS ? "swap" : "cancellation";
      const source = take();
      const target = kind === "swap" ? take(source.familyId) : null;
      const pair = target ? [source, target] : [source];
      await db.query("update assignments set status = $2 where id = any($1)", [
        pair.map((place) => place.id),
        `${kind}_pending`,
      ]);
      const made = await db.query(
        `insert into change_requests (organization_id, assignment_id, target_assignment_id, kind, reason,
                                      source_task_id, source_assignment_version, target_task_id, target_assignment_version)
         select $1, a.id, b.id, $4, 'Lejárt próbakérelem', a.task_id, a.version, b.task_id, b.version
           from assignments a left join assignments b on b.id = $3
          where a.id = $2
         returning id`,
        [plan.organization.id, source.id, target?.id ?? null, kind],
      );
      requestIds.push(String(made.rows[0].id));
      used.push(...pair);
    }
    for (const place of used) await setStart(db, place.taskId, "-1 day");
    await db.query("analyze");
    return { requestIds, places: used };
  }

  /** The content of everything the daily check may write. */
  const checkedData = async () =>
    (
      await db.query(
        ["change_requests", "assignments", "tasks", "notifications"]
          .map(
            (table) =>
              `select '${table}' as name, count(*)::int as n,
                      md5(coalesce(string_agg(md5(x::text), '' order by md5(x::text)), '')) as digest
                 from ${table} x`,
          )
          .join(" union all "),
      )
    ).rows;

  it("ends 100 overdue requests in the daily check, and a second run the same day changes nothing (NFR9.3)", async () => {
    const openRequests = () => count("select count(*) from change_requests where status = 'open'");
    const openBefore = await openRequests();
    assert.equal(
      await count(
        `select count(*) from change_requests r
          where r.status = 'open' and dutychanges_earliest_start(r.id) <= now()`,
      ),
      0,
      "no request is overdue before the invented ones",
    );
    const overdue = await inventOverdueRequests();
    const total = OVERDUE_SWAPS + OVERDUE_CANCELLATIONS;
    assert.equal(overdue.requestIds.length, total);
    assert.equal(await openRequests(), openBefore + total);

    const now = (await db.query("select now()::text as now")).rows[0].now as string;
    const run = async () => {
      const started = performance.now();
      const result = await db.query(
        "select dutychanges_swap_expiry_check($1::timestamptz) as result",
        [now],
      );
      const elapsed = performance.now() - started;
      return { elapsed, result: result.rows[0].result as { created: number; skipped: number } };
    };

    const noticesBefore = await count("select count(*) from notifications");
    const first = await run();
    const notices = (await count("select count(*) from notifications")) - noticesBefore;
    const ended = (
      await db.query(
        `select kind, status, ended_reason, count(*)::int as n from change_requests
          where id = any($1) group by kind, status, ended_reason order by kind`,
        [overdue.requestIds],
      )
    ).rows;
    assert.deepEqual(ended, [
      {
        kind: "cancellation",
        status: "expired",
        ended_reason: "duty_started",
        n: OVERDUE_CANCELLATIONS,
      },
      { kind: "swap", status: "expired", ended_reason: "earlier_duty_started", n: OVERDUE_SWAPS },
    ]);
    assert.equal(await openRequests(), openBefore, "the other open requests stay open");
    for (const place of overdue.places) {
      const row = await placeRow(db, place.id);
      assert.deepEqual([row.status, row.family_id], ["active", place.familyId], place.id);
    }
    assert.ok(notices >= total, `${notices} notices`);
    assert.deepEqual(first.result, { created: notices, skipped: 0 });

    const afterFirst = await checkedData();
    const second = await run();
    assert.deepEqual(second.result, { created: 0, skipped: 0 });
    assert.deepEqual(await checkedData(), afterFirst, "the second run changes nothing");

    report(
      `daily swap expiry check on the large seed in ${LARGE_SCHEMA}, ${total} overdue requests (${OVERDUE_SWAPS} swaps, ${OVERDUE_CANCELLATIONS} cancellations, ${overdue.places.length} places, ${notices} notices): first run ${first.elapsed.toFixed(1)} ms, second run ${second.elapsed.toFixed(1)} ms (each must be under ${DAILY_CHECK_LIMIT_MS} ms)`,
    );
    assert.ok(first.elapsed < DAILY_CHECK_LIMIT_MS, `first run: ${first.elapsed.toFixed(0)} ms`);
    assert.ok(second.elapsed < DAILY_CHECK_LIMIT_MS, `second run: ${second.elapsed.toFixed(0)} ms`);
  });
});
