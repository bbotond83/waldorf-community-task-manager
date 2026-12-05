import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  CO_PARENT_F1,
  DIRECTORY_SCHEMAS,
  openDirectoryDatabase,
  ORGANIZATION,
  OTHER_ADMIN,
  TEACHER_G1,
} from "./directory-support.ts";
import {
  caller,
  checklistOf,
  COMMUNITY_EVENT,
  GROUP_EVENT,
  idsOf,
  makeOrganiser,
  nextKey,
  seedEventWorld,
  seedSampleChecklist,
  uuid,
} from "./checklist-support.ts";
import { failureOf } from "./identity-support.ts";
import { asActor, bindSchema, openDatabase, root } from "./stack-support.ts";
import {
  ADMIN_G1,
  ADMIN_G2,
  PARENT_F1,
  PARENT_F2,
  PARENT_ROW_ADMIN_G2,
  PARENT_ROW_F2,
  SUPER_ADMIN,
} from "./working-groups-support.ts";

/**
 * U4 FR9.1 to FR9.3 (BR2.1 to BR2.4, NFR5.1 to NFR5.4): sign-up and checklist claim notes reach only the writer's
 * family, the event's organising team and the super admin, through the two read functions only. The event is the
 * first group's event: its coordinator (ADMIN_G1) is in the team, the second coordinator's parent record is marked
 * organiser on an event role (so ADMIN_G2 is in the team without edit rights), the first family (PARENT_F1 and its
 * co-parent) and the second family (PARENT_F2) sign up and claim with notes. All names and notes are invented.
 *
 * The fixed list: allowed, refused, out of reach, outdated screen (organiser mark removed), repeated read, and a read
 * while a note is being saved (reads take no lock). The last block checks the migrations themselves: every function
 * that touches a note column is a pinned reader or writer, a writer builds no note answer, and no function turns a whole
 * row of either table into JSON.
 */
type Result = Awaited<ReturnType<ReturnType<typeof caller>>>;
type Signup = { id: string; note: string | null; is_own: boolean; family_display_name: string };
type EventPage = Result & { signups: Signup[] };

const NOTE_F1 = "Hozok két tálca pogácsát";
const NOTE_F2 = "Fél órával korábban érkezem";
const CLAIM_NOTE_F1 = "Hozok hosszabbítót";
const CLAIM_NOTE_F2 = "Csak délután érek rá";
const TYPED_NOTE = "A nagymama segít";

/** A super admin who also has a parent record of their own (an invented family). */
const ADMIN_FAMILY = uuid(9601);
const ADMIN_PARENT_ROW = uuid(9602);

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`private notes in ${schema}`, () => {
    let db: pg.Client;
    let holder: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
      holder = await openDatabase();
      await bindSchema(holder, schema);
    });
    after(async () => {
      await holder.end();
      await db.end();
    });

    const call = caller(() => db, schema);
    let signupF1 = "";
    let claimTask = "";

    beforeEach(async () => {
      await seedEventWorld(db, schema);
      await db.query("delete from checklist_templates");
      await seedSampleChecklist(call, ADMIN_G1, GROUP_EVENT, true, db);
      await makeOrganiser(db, GROUP_EVENT, PARENT_ROW_ADMIN_G2);
      const first = await call(PARENT_F1, "event_signup_add($1, $2, $3, $4)", [
        nextKey("su"),
        GROUP_EVENT,
        NOTE_F1,
        null,
      ]);
      assert.equal(first.state, "success", String(first.code));
      signupF1 = first.reference as string;
      const second = await call(PARENT_F2, "event_signup_add($1, $2, $3, $4)", [
        nextKey("su"),
        GROUP_EVENT,
        NOTE_F2,
        null,
      ]);
      assert.equal(second.state, "success", String(second.code));
      const ids = await idsOf(db, GROUP_EVENT);
      claimTask = ids.task("Székek bevitele");
      for (const [account, note] of [
        [PARENT_F1, CLAIM_NOTE_F1],
        [PARENT_F2, CLAIM_NOTE_F2],
      ] as const) {
        const claimed = await call(account, "checklist_claim($1, $2, $3, $4)", [
          nextKey("cl"),
          claimTask,
          note,
          null,
        ]);
        assert.equal(claimed.state, "success", String(claimed.code));
      }
      const typed = await call(ADMIN_G1, "checklist_claim_typed($1, $2, $3, $4, $5)", [
        nextKey("ty"),
        ids.task("Nyári virágok"),
        "Vendég Vilma",
        TYPED_NOTE,
        null,
      ]);
      assert.equal(typed.state, "success", String(typed.code));
    });

    /** The sign-up notes a reader gets, sorted, with null for a hidden one. */
    const signupNotes = async (account: string, event = GROUP_EVENT) => {
      const page = (await call(account, "event_get($1)", [event])) as EventPage;
      assert.equal(page.state, "success", String(page.code));
      return page.signups.map((row) => row.note);
    };
    /** Every claim note a reader gets on the checklist, in order, with null for a hidden one. */
    const claimNotes = async (account: string) => {
      const view = await checklistOf(call, account, GROUP_EVENT);
      assert.equal(view.state, "success", String(view.code));
      return view.item.sections
        .flatMap((section) => section.tasks)
        .flatMap((task) => task.claims.map((claim) => claim.note));
    };
    const ALL_SIGNUP_NOTES = [NOTE_F1, NOTE_F2];
    const ALL_CLAIM_NOTES = [CLAIM_NOTE_F1, CLAIM_NOTE_F2, TYPED_NOTE];

    describe("sign-up notes (event_get)", () => {
      it("allowed: the writer's family (both parents), the coordinator, an organiser on an event role and the super admin with or without a parent record (BR2.1)", async () => {
        assert.deepEqual(await signupNotes(PARENT_F1), [NOTE_F1, null]);
        assert.deepEqual(await signupNotes(CO_PARENT_F1), [NOTE_F1, null]);
        assert.deepEqual(await signupNotes(PARENT_F2), [null, NOTE_F2]);
        assert.deepEqual(await signupNotes(ADMIN_G1), ALL_SIGNUP_NOTES);
        assert.deepEqual(await signupNotes(ADMIN_G2), ALL_SIGNUP_NOTES);
        assert.deepEqual(await signupNotes(SUPER_ADMIN), ALL_SIGNUP_NOTES);
        await db.query(
          "insert into families (id, organization_id, display_name) values ($1, $2, 'Adminisztrátor család')",
          [ADMIN_FAMILY, ORGANIZATION],
        );
        await db.query(
          "insert into parents (id, organization_id, family_id, display_name, account_id) values ($1, $2, $3, 'Admin Ágota', $4)",
          [ADMIN_PARENT_ROW, ORGANIZATION, ADMIN_FAMILY, SUPER_ADMIN],
        );
        assert.deepEqual(await signupNotes(SUPER_ADMIN), ALL_SIGNUP_NOTES);
      });

      it("refused: another family, a teacher and an organiser of another event get the rows with no note (BR2.1, BR2.2)", async () => {
        const teacher = (await call(TEACHER_G1, "event_get($1)", [GROUP_EVENT])) as EventPage;
        assert.equal(teacher.state, "success");
        assert.deepEqual(
          teacher.signups.map((row) => row.note),
          [null, null],
        );
        assert.equal(teacher.signups.length, 2, "the rows themselves are still there");
        // The second family's parent is made organiser of another event: that gives nothing on this one.
        await makeOrganiser(db, COMMUNITY_EVENT, PARENT_ROW_F2);
        assert.deepEqual(await signupNotes(PARENT_F2), [null, NOTE_F2]);
        assert.deepEqual(await signupNotes(PARENT_F2, COMMUNITY_EVENT), []);
      });

      it("out of reach: a super admin of another community gets EVENT_UNAVAILABLE as today", async () => {
        const result = await call(OTHER_ADMIN, "event_get($1)", [GROUP_EVENT]);
        assert.deepEqual([result.state, result.code], ["denied", "EVENT_UNAVAILABLE"]);
        assert.equal((result as Partial<EventPage>).signups, undefined);
      });

      it("outdated screen: once the organiser mark is removed, the next read hides the notes", async () => {
        assert.deepEqual(await signupNotes(ADMIN_G2), ALL_SIGNUP_NOTES);
        await db.query("update event_roles set is_organiser = false where parent_id = $1", [
          PARENT_ROW_ADMIN_G2,
        ]);
        assert.deepEqual(await signupNotes(ADMIN_G2), [null, null]);
      });

      it("repeated read: the same reader gets the same answer twice", async () => {
        for (const account of [PARENT_F1, TEACHER_G1, ADMIN_G1]) {
          const once = await call(account, "event_get($1)", [GROUP_EVENT]);
          const again = await call(account, "event_get($1)", [GROUP_EVENT]);
          assert.deepEqual(again, once);
        }
      });

      it("two at once: a read while another session saves a note does not wait and sees the committed note; the next read sees the new one", async () => {
        await holder.query("begin");
        try {
          await holder.query("update event_signups set note = $2 where id = $1", [
            signupF1,
            "Átírt megjegyzés",
          ]);
          const started = Date.now();
          assert.deepEqual(await signupNotes(ADMIN_G1), ALL_SIGNUP_NOTES);
          assert.ok(Date.now() - started < 2000, "the read took no lock and did not wait");
          await holder.query("commit");
        } catch (error) {
          await holder.query("rollback");
          throw error;
        }
        assert.deepEqual(await signupNotes(ADMIN_G1), ["Átírt megjegyzés", NOTE_F2]);
        assert.deepEqual(await signupNotes(PARENT_F2), [null, NOTE_F2]);
      });
    });

    describe("claim notes (checklist_get)", () => {
      it("allowed: the claimant's family (both parents), the team (coordinator, event-role organiser) and the super admin; a typed-name claim's note only to the team (BR2.4)", async () => {
        assert.deepEqual(await claimNotes(PARENT_F1), [CLAIM_NOTE_F1, null, null]);
        assert.deepEqual(await claimNotes(CO_PARENT_F1), [CLAIM_NOTE_F1, null, null]);
        assert.deepEqual(await claimNotes(PARENT_F2), [null, CLAIM_NOTE_F2, null]);
        assert.deepEqual(await claimNotes(ADMIN_G1), ALL_CLAIM_NOTES);
        assert.deepEqual(await claimNotes(ADMIN_G2), ALL_CLAIM_NOTES);
        assert.deepEqual(await claimNotes(SUPER_ADMIN), ALL_CLAIM_NOTES);
      });

      it("refused: a teacher reads no note at all, the typed name's note included; counts and names stay (BR2.2, BR2.4)", async () => {
        assert.deepEqual(await claimNotes(TEACHER_G1), [null, null, null]);
        const view = await checklistOf(call, TEACHER_G1, GROUP_EVENT);
        const task = view.item.sections
          .flatMap((section) => section.tasks)
          .find((row) => row.id === claimTask)!;
        assert.equal(task.helpers_taken, 2);
        assert.deepEqual(
          task.claims.map((claim) => claim.parent_display_name),
          ["Fenyő Anna", "Napraforgó Csilla"],
        );
      });

      it("out of reach: a super admin of another community gets EVENT_UNAVAILABLE as today", async () => {
        const result = await call(OTHER_ADMIN, "checklist_get($1)", [GROUP_EVENT]);
        assert.deepEqual([result.state, result.code], ["denied", "EVENT_UNAVAILABLE"]);
      });

      it("outdated screen: once the organiser mark is removed, the next read hides the claim notes", async () => {
        assert.deepEqual(await claimNotes(ADMIN_G2), ALL_CLAIM_NOTES);
        await db.query("update event_roles set is_organiser = false where parent_id = $1", [
          PARENT_ROW_ADMIN_G2,
        ]);
        assert.deepEqual(await claimNotes(ADMIN_G2), [null, null, null]);
      });

      it("repeated read: the same reader gets the same checklist twice", async () => {
        for (const account of [PARENT_F2, TEACHER_G1, ADMIN_G2]) {
          const once = await checklistOf(call, account, GROUP_EVENT);
          const again = await checklistOf(call, account, GROUP_EVENT);
          assert.deepEqual(again, once);
        }
      });

      it("two at once: a read while another session saves a claim note does not wait and sees the committed note", async () => {
        await holder.query("begin");
        try {
          await holder.query(
            "update checklist_claims set note = $2 where task_id = $1 and note = $3",
            [claimTask, "Új megjegyzés", CLAIM_NOTE_F1],
          );
          const started = Date.now();
          assert.deepEqual(await claimNotes(PARENT_F1), [CLAIM_NOTE_F1, null, null]);
          assert.ok(Date.now() - started < 2000, "the read took no lock and did not wait");
          await holder.query("commit");
        } catch (error) {
          await holder.query("rollback");
          throw error;
        }
        assert.deepEqual(await claimNotes(PARENT_F1), ["Új megjegyzés", null, null]);
      });
    });

    describe("a hidden note leaves no trace (BR2.2, NFR5.3)", () => {
      it("an allowed and a not-allowed reader get the same answer, key by key, except the note", async () => {
        // Only the first family's sign-up and claim stay, so neither reader owns a row: the co-parent of the first
        // family may read the notes, the second family's parent may not.
        await db.query(
          "delete from event_signups where family_id <> (select family_id from event_signups where id = $1)",
          [signupF1],
        );
        await db.query("delete from checklist_claims where note is distinct from $1", [
          CLAIM_NOTE_F1,
        ]);
        const withoutNotes = (value: unknown): unknown => {
          if (Array.isArray(value)) return value.map(withoutNotes);
          if (value && typeof value === "object") {
            return Object.fromEntries(
              Object.entries(value)
                .filter(([key]) => key !== "note")
                .map(([key, inner]) => [key, withoutNotes(inner)]),
            );
          }
          return value;
        };
        const allowedEvent = (await call(CO_PARENT_F1, "event_get($1)", [
          GROUP_EVENT,
        ])) as EventPage;
        const refusedEvent = (await call(PARENT_F2, "event_get($1)", [GROUP_EVENT])) as EventPage;
        assert.equal(allowedEvent.signups[0]!.note, NOTE_F1);
        assert.equal(refusedEvent.signups[0]!.note, null);
        assert.ok(
          "note" in refusedEvent.signups[0]!,
          "the key is there, empty, like a row without a note",
        );
        assert.deepEqual(withoutNotes(refusedEvent), withoutNotes(allowedEvent));
        const allowedList = await checklistOf(call, CO_PARENT_F1, GROUP_EVENT);
        const refusedList = await checklistOf(call, PARENT_F2, GROUP_EVENT);
        assert.deepEqual(
          allowedList.item.sections
            .flatMap((s) => s.tasks)
            .flatMap((t) => t.claims.map((c) => c.note)),
          [CLAIM_NOTE_F1],
        );
        assert.deepEqual(withoutNotes(refusedList), withoutNotes(allowedList));
      });
    });

    describe("the tables stay closed (BR2.3, NFR5.4)", () => {
      it("anon, authenticated and service_role read no row of either table directly", async () => {
        for (const table of ["event_signups", "checklist_claims"]) {
          for (const actor of [
            { role: "anon" as const },
            { role: "authenticated" as const, account: ADMIN_G1 },
            { role: "authenticated" as const, account: PARENT_F1 },
            { role: "service_role" as const },
          ]) {
            let rows: unknown[] = [];
            const failure = await failureOf(async () => {
              rows = await asActor(
                db,
                schema,
                actor,
                async () => (await db.query(`select note from ${table}`)).rows,
              );
            });
            if (failure) {
              assert.equal(failure.code, "42501", `${actor.role} on ${table}: ${failure.message}`);
            } else {
              assert.deepEqual(rows, [], `${actor.role} reads no row of ${table}`);
            }
          }
        }
        assert.ok(
          Number((await db.query("select count(*) from event_signups")).rows[0].count) > 0,
          "the rows exist, so an empty answer means closed",
        );
      });
    });

    describe("reader and writer catalogue (NFR5.4)", () => {
      it("every function that touches a note column is a pinned reader or writer; writers build no note answer; no function turns a whole row into JSON", () => {
        const functions = finalDefinitions();
        const touching = [...functions]
          .filter(([, body]) => TABLES.test(body) && /\bnote\b/.test(body))
          .map(([name]) => name)
          .sort();
        assert.deepEqual(
          touching,
          [...NOTE_READERS, ...NOTE_WRITERS].sort(),
          "a function that touches a note column must be put on the reader or writer list on purpose",
        );
        for (const name of NOTE_READERS) {
          assert.match(
            functions.get(name)!,
            /'note',\s*case when/,
            `${name} returns a note only through the guarded case`,
          );
        }
        for (const name of NOTE_WRITERS) {
          assert.doesNotMatch(functions.get(name)!, /'note'\s*,/, `${name} must not return a note`);
        }
        const wholeRows = [...functions]
          .filter(([, body]) => TABLES.test(body) && turnsWholeRowIntoJson(body))
          .map(([name]) => name);
        assert.deepEqual(wholeRows, []);
      });

      it("the whole-row check itself catches each shape it looks for", () => {
        for (const body of [
          "select jsonb_agg(to_jsonb(s)) from event_signups s",
          "select row_to_json(c) from checklist_claims c",
          "select jsonb_populate_record(null::checklist_claims, x)",
          "select s.* from event_signups s",
          "declare v_row checklist_claims%rowtype; begin return to_jsonb(v_row); end",
          "select to_jsonb(event_signups) from event_signups",
        ]) {
          assert.ok(turnsWholeRowIntoJson(body.toLowerCase()), body);
        }
        assert.ok(!turnsWholeRowIntoJson("select to_jsonb(p_name) from checklist_claims c"));
      });
    });
  });
}

const TABLES = /\b(event_signups|checklist_claims)\b/;
const NOTE_READERS = ["event_get", "checklist_get"];
const NOTE_WRITERS = [
  "event_signup_add",
  "event_signup_change",
  "events_removal_apply",
  "checklist_claim",
  "checklist_claim_typed",
  "checklist_claim_change",
  "checklists_removal_apply",
];

/** True when a body turns a whole row of either note table into JSON, or selects all of its columns. */
function turnsWholeRowIntoJson(body: string): boolean {
  if (/jsonb?_populate_record(set)?\s*\(\s*null::(event_signups|checklist_claims)\b/.test(body)) {
    return true;
  }
  const names = new Set<string>(["event_signups", "checklist_claims"]);
  for (const match of body.matchAll(
    /\b(?:from|join)\s+(?:event_signups|checklist_claims)\b(?:\s+(?:as\s+)?(\w+))?/g,
  )) {
    if (
      match[1] &&
      !/^(where|on|join|left|inner|order|group|for|limit|using|set)$/.test(match[1])
    ) {
      names.add(match[1]);
    }
  }
  for (const match of body.matchAll(/\b(\w+)\s+(?:event_signups|checklist_claims)%rowtype/g)) {
    names.add(match[1]!);
  }
  for (const name of names) {
    if (new RegExp(`\\b(?:to_jsonb?|row_to_json)\\s*\\(\\s*${name}\\s*\\)`).test(body)) return true;
    if (new RegExp(`\\b${name}\\.\\*`).test(body)) return true;
  }
  return false;
}

/**
 * The function bodies as the migrations leave them, in file order (the same reading as
 * src/data/notification-use-cases.test.ts): a later definition replaces an earlier one, a rename moves it, a drop
 * removes it. Bodies are lower-cased.
 */
function finalDefinitions(): Map<string, string> {
  const directory = `${root}supabase/migrations`;
  const functions = new Map<string, string>();
  for (const file of readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    const text = readFileSync(`${directory}/${file}`, "utf8");
    for (const match of text.matchAll(
      /create (?:or replace )?function (\w+)\s*\(|alter function (\w+)\s*\([^)]*\)\s*rename to (\w+)|drop function (?:if exists )?(\w+)\s*\(/gi,
    )) {
      if (match[4]) {
        functions.delete(match[4]);
        continue;
      }
      if (match[2]) {
        const moved = functions.get(match[2]);
        if (moved !== undefined) {
          functions.delete(match[2]);
          functions.set(match[3]!, moved);
        }
        continue;
      }
      const start = text.indexOf("$$", match.index);
      const end = start >= 0 ? text.indexOf("$$", start + 2) : -1;
      if (start < 0 || end < 0) continue;
      functions.set(match[1]!, text.slice(start + 2, end).toLowerCase());
    }
  }
  return functions;
}
