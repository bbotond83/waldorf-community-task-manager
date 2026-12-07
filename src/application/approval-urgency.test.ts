import assert from "node:assert/strict";
import test from "node:test";
import type { AdminItemModel } from "./contracts.ts";
import { isUrgentApproval, isUrgentCancellation, sortUrgentFirst } from "./approval-urgency.ts";

// A fixed "now"; every start time below is set relative to it, so no test depends on today's date.
const NOW = new Date("2026-03-10T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const startsIn = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

const item = (id: string, startsInMs: number | undefined, state = "pending"): AdminItemModel => ({
  id,
  title: `Lemondási kérelem – ${id}`,
  state,
  version: 1,
  approval: {
    reason: null,
    ...(startsInMs === undefined ? {} : { taskStartsAt: startsIn(startsInMs) }),
  },
});

test("a request is urgent with 47 hours left and with exactly 48 hours left, not with 49 hours left", () => {
  assert.equal(isUrgentCancellation(startsIn(47 * HOUR), NOW), true);
  assert.equal(isUrgentCancellation(startsIn(48 * HOUR), NOW), true);
  assert.equal(isUrgentCancellation(startsIn(48 * HOUR + 1), NOW), false);
  assert.equal(isUrgentCancellation(startsIn(49 * HOUR), NOW), false);
});

test("urgency follows the time left now: a request sent 5 days early is urgent once 10 hours are left", () => {
  // The request was sent 5 days before the duty; what counts is the 10 hours left at the moment the page is shown.
  const sentEarly: AdminItemModel = {
    ...item("korai", 10 * HOUR),
    approval: {
      reason: null,
      submittedAt: new Date(NOW.getTime() - 4 * 24 * HOUR - 14 * HOUR).toISOString(),
      taskStartsAt: startsIn(10 * HOUR),
    },
  };
  assert.equal(isUrgentApproval(sentEarly, NOW), true);
});

test("a duty that started 1 minute ago, or starts this very moment, is expired and never urgent", () => {
  assert.equal(isUrgentCancellation(startsIn(-60 * 1000), NOW), false);
  assert.equal(isUrgentCancellation(startsIn(0), NOW), false);
});

test("a missing or unreadable start time is never urgent", () => {
  assert.equal(isUrgentCancellation(undefined, NOW), false);
  assert.equal(isUrgentCancellation("", NOW), false);
  assert.equal(isUrgentCancellation("nem dátum", NOW), false);
  assert.equal(isUrgentApproval({ id: "x", title: "x", state: "pending" }, NOW), false);
});

test("a decided request is not urgent, however close its duty is", () => {
  assert.equal(isUrgentApproval(item("jovahagyott", 2 * HOUR, "approved"), NOW), false);
  assert.equal(isUrgentApproval(item("elutasitott", 2 * HOUR, "rejected"), NOW), false);
});

test("urgent requests go first and each group keeps its given order", () => {
  const items = [
    item("a", 72 * HOUR),
    item("b", 47 * HOUR),
    item("c", 49 * HOUR),
    item("d", 5 * HOUR),
    item("e", 2 * HOUR, "approved"),
  ];
  assert.deepEqual(
    sortUrgentFirst(items, NOW).map((entry) => entry.id),
    ["b", "d", "a", "c", "e"],
  );
  assert.deepEqual(sortUrgentFirst([], NOW), []);
});
