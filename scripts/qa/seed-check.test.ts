import assert from "node:assert/strict";
import test from "node:test";
import { SEED_PLAN_WINDOW, checkSeedData } from "./seed-check.ts";

function client(families: number, weeks: number) {
  return {
    async query(sql: string) {
      return sql.includes("count(*)")
        ? { rows: [{ n: families }] }
        : { rows: Array.from({ length: weeks }, () => ({ id: "task" })) };
    },
  };
}

test("passes with the large set: enough families and a future published week", async () => {
  assert.deepEqual(await checkSeedData(client(30, 1), "worker_1", "a@example.test"), {
    activeFamilies: 30,
  });
});

test("fails with the small set and names the family count", async () => {
  await assert.rejects(
    checkSeedData(client(6, 1), "worker_1", "a@example.test"),
    /QA_SEED_DATA_MISSING: 6 active families/,
  );
});

test("fails with no future published week and names the plan's date window", async () => {
  await assert.rejects(
    checkSeedData(client(30, 0), "worker_1", "a@example.test"),
    (error: Error) =>
      error.message.includes("QA_SEED_DATA_MISSING") && error.message.includes(SEED_PLAN_WINDOW),
  );
});
