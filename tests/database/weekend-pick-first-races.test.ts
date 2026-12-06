import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  callFunction,
  DIRECTORY_SCHEMAS,
  GROUP_1,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  PARENT_F1,
  PARENT_F2,
  SUPER_ADMIN,
} from "./directory-support.ts";
import { count, uuid } from "./identity-support.ts";
import { runningSchoolYear } from "./relative-dates.ts";
import {
  FAMILY_ADMIN_G1,
  FAMILY_NO_GROUP,
  FAMILY_SIX,
  PARENT_NG,
  PARENT_SIX,
} from "./rota-full-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";
import { PLACE_AG1_T2, placeRow, seedSwapWorld } from "./swaps-support.ts";
import { forcedOverlap, type HeldCall, type NamedLock } from "./two-at-once-support.ts";
import {
  pickInvariantProblems,
  publishedWeekend,
  slotOf,
  type WeekendWorld,
} from "./weekend-picks-support.ts";

/**
 * The first pick of a picking week against a change of the week, forced into both orders (U5, FR12.4, FR12.5, BR4.1 to
 * BR4.7). The picking family's first pick (weekend_pick_set) and the three commands that move or end a picking week
 * (swap acceptance, administrator reassignment, approved cancellation) all lock the weekend's slot duties and then
 * every slot place of the weekend before anything else (BR77.1), whether or not a pick exists yet. The call that is ahead
 * therefore holds those rows in an open transaction, the other call is sent and seen waiting on it, and then the first
 * call commits. The cases run for the indoor-cleaning and for the front-garden week, before the weekend's Saturday.
 * The existing races change a pick that already exists (swaps-races.test.ts); this file covers the first pick.
 *
 * Fixed list: the rules of the pick (allowed, refused, out of reach, outdated screen, repeated click) are in
 * weekend-picks.test.ts and weekend-picks-races.test.ts; every case here is "two at once".
 */
type Job = {
  name: string;
  week: (w: WeekendWorld) => { id: string; family: string };
  account: string;
};
const JOBS: Job[] = [
  { name: "indoor-cleaning", week: (w) => w.indoor, account: PARENT_F1 },
  { name: "front-garden", week: (w) => w.front, account: PARENT_F2 },
];
const PICKED = "saturday_opening";

type Move = {
  /** The call that moves or ends the picking week, and the family that has the week afterwards (null: nobody). */
  call: HeldCall;
  newFamily: string | null;
  newAccount: string | null;
};

type Action = {
  rule: { pickAhead: string; actionAhead: string };
  title: string;
  /** Sets the case up (outside the overlap) and returns the call to run. */
  prepare: (ctx: Ctx, job: Job) => Promise<Move>;
};

type Ctx = {
  db: pg.Client;
  schema: string;
  world: WeekendWorld;
  /** The picking week's duty, place and place version, as an administrator's screen shows them. */
  weekPlace: (job: Job) => Promise<{ duty_id: string; place_id: string; version: number }>;
};

const asWeekendFamily = FAMILY_NO_GROUP;

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`weekend first-pick two at once in ${schema}`, () => {
    let db: pg.Client;
    let holder: pg.Client;
    let waiter: pg.Client;
    let observer: pg.Client;
    let world: WeekendWorld;
    before(async () => {
      db = await openDirectoryDatabase(schema);
      [holder, waiter, observer] = await Promise.all([
        openDatabase(),
        openDatabase(),
        openDatabase(),
      ]);
      await useSchema(waiter, schema);
    });
    after(async () => {
      await Promise.all([holder.end(), waiter.end(), observer.end()]);
      await db.end();
    });
    beforeEach(async () => {
      await seedSwapWorld(db, schema);
      await runningSchoolYear(db);
      world = await publishedWeekend(db, schema);
    });

    const call = (account: string, sql: string, values: unknown[]) =>
      callFunction(db, schema, account, sql, values);
    const answer = (result: { state: string; code: string | null }) =>
      `${result.state}/${result.code}`;
    const ctx = (): Ctx => ({
      db,
      schema,
      world,
      weekPlace: async (job) =>
        (
          await db.query(
            "select t.id as duty_id, a.id as place_id, a.version from tasks t join assignments a on a.task_id = t.id and a.status <> 'removed' where t.origin_kind = 'rota_week' and t.origin_id = $1",
            [job.week(world).id],
          )
        ).rows[0],
    });

    /** The slot duties and places of the weekend: the rows the first pick and every week change lock. */
    const slotRows = async () => {
      const rows = (
        await db.query(
          "select t.id as duty_id, a.id as place_id from weekend_slots s join tasks t on t.origin_kind = 'weekend_slot' and t.origin_id = s.id join assignments a on a.task_id = t.id and a.status <> 'removed' where s.weekend_week_id = $1",
          [world.weekend.id],
        )
      ).rows as { duty_id: string; place_id: string }[];
      assert.ok(rows.length >= 5, "the weekend has its slots");
      return {
        duties: rows.map((row) => row.duty_id),
        places: rows.map((row) => row.place_id),
      };
    };
    const slotLocks = async (): Promise<NamedLock[]> => {
      const rows = await slotRows();
      return [
        {
          what: "the weekend's slot duties",
          sql: "select 1 from tasks where id = any ($1::uuid[]) order by id for update nowait",
          values: [rows.duties],
        },
        {
          what: "the weekend's slot places",
          sql: "select 1 from assignments where id = any ($1::uuid[]) order by id for update nowait",
          values: [rows.places],
        },
      ];
    };

    const pickCall = async (job: Job): Promise<HeldCall> => ({
      account: job.account,
      sql: "weekend_pick_set($1, $2, $3, $4)",
      values: [
        nextKey("pick"),
        job.week(world).id,
        PICKED,
        (await slotOf(db, world, PICKED)).place_version,
      ],
    });

    const remindersOf = async (family: string | null) =>
      family === null
        ? 0
        : await count(
            db,
            "notifications n join parents p on p.id = n.parent_id",
            `n.kind = 'weekend_pick_reminder' and p.family_id = '${family}'`,
          );
    const slotHolders = async () => {
      const names = [
        "saturday_opening",
        "saturday_closing",
        "sunday_opening",
        "sunday_closing",
        "shelter_cleaning",
      ];
      const rows: Record<string, string> = {};
      for (const name of names) {
        const slot = await slotOf(db, world, name);
        rows[name] = `${slot.family_id}/${slot.source}`;
      }
      return rows;
    };
    const heldByWeekendFamily = (rows: Record<string, string>, names: string[]) =>
      names.every((name) => rows[name] === `${world.weekend.family}/rota_publish`);
    const slotsOfFamily = async (family: string) =>
      count(
        db,
        "weekend_slots s join tasks t on t.origin_kind = 'weekend_slot' and t.origin_id = s.id join assignments a on a.task_id = t.id and a.status <> 'removed'",
        `s.weekend_week_id = '${world.weekend.id}' and a.family_id = '${family}'`,
      );

    const reassignTo =
      (family: string, account: string): Action["prepare"] =>
      async (c, job) => {
        const week = await c.weekPlace(job);
        return {
          call: {
            account: SUPER_ADMIN,
            sql: "duty_reassign($1, $2, $3, $4)",
            values: [nextKey("move"), week.duty_id, week.version, family],
          },
          newFamily: family,
          newAccount: account,
        };
      };

    const ACTIONS: Action[] = [
      {
        rule: { pickAhead: "BR4.2", actionAhead: "BR4.1" },
        title: "swap acceptance",
        prepare: async (c, job) => {
          const week = await c.weekPlace(job);
          const made = await call(job.account, "swap_request($1, $2, $3, $4, $5, 'Ok')", [
            nextKey("swap"),
            week.place_id,
            week.version,
            PLACE_AG1_T2,
            (await placeRow(db, PLACE_AG1_T2)).version,
          ]);
          assert.equal(made.state, "success", `set-up swap request ${JSON.stringify(made)}`);
          return {
            call: {
              account: ADMIN_G1,
              sql: "swap_respond($1, $2, true, 1)",
              values: [nextKey("accept"), made.reference],
            },
            newFamily: FAMILY_ADMIN_G1,
            newAccount: ADMIN_G1,
          };
        },
      },
      {
        rule: { pickAhead: "BR4.2", actionAhead: "BR4.1" },
        title: "swap acceptance by the weekend's own family",
        prepare: async (c, job) => {
          // A duty of the weekend family's own to swap with: the target of the swap is that family's place.
          const duty = uuid(9831);
          const place = uuid(9832);
          await db.query(
            "insert into tasks (id, organization_id, group_id, event_id, title, capacity, starts_at, ends_at, location) values ($1, $2, $3, null, 'Kerti munka 2', 1, now() + interval '11 days', now() + interval '11 days 2 hours', 'Kert')",
            [duty, ORGANIZATION, GROUP_1],
          );
          const parentRow = (
            await db.query("select id from parents where account_id = $1", [PARENT_NG])
          ).rows[0].id as string;
          await db.query(
            "insert into assignments (id, organization_id, task_id, family_id, parent_id, source) values ($1, $2, $3, $4, $5, 'admin_assign')",
            [place, ORGANIZATION, duty, FAMILY_NO_GROUP, parentRow],
          );
          const week = await c.weekPlace(job);
          const made = await call(job.account, "swap_request($1, $2, $3, $4, $5, 'Ok')", [
            nextKey("swap"),
            week.place_id,
            week.version,
            place,
            (await placeRow(db, place)).version,
          ]);
          assert.equal(made.state, "success", `set-up swap request ${JSON.stringify(made)}`);
          return {
            call: {
              account: PARENT_NG,
              sql: "swap_respond($1, $2, true, 1)",
              values: [nextKey("accept"), made.reference],
            },
            newFamily: FAMILY_NO_GROUP,
            newAccount: PARENT_NG,
          };
        },
      },
      {
        rule: { pickAhead: "BR4.4", actionAhead: "BR4.3" },
        title: "administrator reassignment to another family",
        prepare: reassignTo(FAMILY_SIX, PARENT_SIX),
      },
      {
        rule: { pickAhead: "BR4.4", actionAhead: "BR4.3" },
        title: "administrator reassignment to the weekend's own family",
        prepare: reassignTo(asWeekendFamily, PARENT_NG),
      },
      {
        rule: { pickAhead: "BR4.6", actionAhead: "BR4.5" },
        title: "approved cancellation",
        prepare: async (c, job) => {
          const week = await c.weekPlace(job);
          const made = await call(job.account, "cancellation_request($1, $2, $3, 'Beteg')", [
            nextKey("cancel"),
            week.place_id,
            week.version,
          ]);
          assert.equal(made.state, "success", `set-up cancellation ${JSON.stringify(made)}`);
          return {
            call: {
              account: SUPER_ADMIN,
              sql: "cancellation_decide($1, $2, true, 1)",
              values: [nextKey("decide"), made.reference],
            },
            newFamily: null,
            newAccount: null,
          };
        },
      },
    ];

    for (const job of JOBS) {
      for (const action of ACTIONS) {
        for (const order of ["pick", "action"] as const) {
          const rule = order === "pick" ? action.rule.pickAhead : action.rule.actionAhead;
          const label = `${rule} first pick and ${action.title}, ${job.name} week, ${
            order === "pick" ? "pick ahead" : `${action.title} ahead`
          }`;
          it(`two at once: ${label}`, async () => {
            const move = await action.prepare(ctx(), job);
            const pick = await pickCall(job);
            const former = job.week(world).family;
            const remindersBefore = await remindersOf(move.newFamily);
            const send = (what: HeldCall) =>
              callFunction(waiter, schema, what.account, what.sql, what.values);
            const overlap = (hold: HeldCall, other: HeldCall) =>
              slotLocks().then((named) =>
                forcedOverlap({
                  label,
                  schema,
                  observer,
                  holder,
                  waiter,
                  hold,
                  named,
                  send: () => send(other),
                }),
              );
            const newOwnsPicks = move.newFamily !== null && move.newFamily !== asWeekendFamily;
            if (order === "pick") {
              const { held, waited } = await overlap(pick, move.call);
              assert.equal(held.state, "success", `${label}: the pick ${answer(held)}`);
              assert.equal(waited.state, "success", `${label}: the change ${answer(waited)}`);
              const holders = await slotHolders();
              if (newOwnsPicks) {
                // BR4.2, BR4.4: the pick moved with the week to the new family, which owes no new request.
                assert.equal(
                  holders[PICKED],
                  `${move.newFamily}/weekend_pick`,
                  `${label}: picked slot`,
                );
                assert.equal(await count(db, "weekend_picks"), 1, `${label}: one pick`);
                assert.equal(
                  await remindersOf(move.newFamily),
                  remindersBefore,
                  `${label}: no new pick request`,
                );
              } else {
                // The new family is the weekend's own, or nobody has the week: the pick is undone and the slot goes back.
                assert.equal(await count(db, "weekend_picks"), 0, `${label}: the pick is undone`);
                assert.equal(
                  heldByWeekendFamily(holders, Object.keys(holders)),
                  true,
                  `${label}: every slot is with the weekend family (${JSON.stringify(holders)})`,
                );
              }
              assert.equal(
                await slotsOfFamily(former),
                0,
                `${label}: the former family holds no slot`,
              );
            } else {
              const { held, waited } = await overlap(move.call, pick);
              assert.equal(held.state, "success", `${label}: the change ${answer(held)}`);
              assert.equal(
                answer(waited),
                "denied/authorization_denied",
                `${label}: the former family's first pick`,
              );
              assert.equal(await count(db, "weekend_picks"), 0, `${label}: no pick exists`);
              const holders = await slotHolders();
              assert.equal(
                heldByWeekendFamily(holders, Object.keys(holders)),
                true,
                `${label}: every slot is with the weekend family (${JSON.stringify(holders)})`,
              );
              assert.equal(
                await slotsOfFamily(former),
                0,
                `${label}: the former family holds no slot`,
              );
              assert.equal(
                await remindersOf(move.newFamily),
                remindersBefore + (newOwnsPicks ? 1 : 0),
                `${label}: one pick request to the new family, only when it owes a pick`,
              );
              if (newOwnsPicks) {
                // BR4.1: the new family can pick now.
                const later = await call(move.newAccount!, "weekend_pick_set($1, $2, $3, $4)", [
                  nextKey("pick"),
                  job.week(world).id,
                  PICKED,
                  (await slotOf(db, world, PICKED)).place_version,
                ]);
                assert.equal(
                  later.state,
                  "success",
                  `${label}: the new family picks ${answer(later)}`,
                );
                assert.equal(
                  (await slotOf(db, world, PICKED)).family_id,
                  move.newFamily,
                  `${label}: the new family holds the slot`,
                );
              }
            }
            assert.deepEqual(await pickInvariantProblems(db), [], `${label}: BR4.7 invariant`);
            assert.equal(
              (await count(db, "weekend_picks", `rota_week_id = '${job.week(world).id}'`)) <= 1,
              true,
              `${label}: at most one pick for the week`,
            );
          });
        }
      }
    }
  });
}
