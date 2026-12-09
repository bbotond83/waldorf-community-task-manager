import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deliverUntilSent, type DeliveryProgress } from "./deliver-until.ts";

/** A fake queue: each pass sends `perPass` emails; the test's own emails are last in line. */
function fakeQueue(older: number, perPass: number, own = 2) {
  const state = { older, own, passes: 0 };
  return {
    state,
    deliverPass: async () => {
      state.passes += 1;
      let room = perPass;
      const fromOlder = Math.min(room, state.older);
      state.older -= fromOlder;
      room -= fromOlder;
      state.own -= Math.min(room, state.own);
      return 0;
    },
    progress: async (): Promise<DeliveryProgress> => ({
      unsent: state.own,
      ahead: state.older,
    }),
  };
}

describe("deliverUntilSent", () => {
  it("makes one pass when the own emails are reached at once", async () => {
    const queue = fakeQueue(0, 50);
    const result = await deliverUntilSent(queue);
    assert.deepEqual(result, { code: 0, passes: 1, unsent: 0, ahead: 0 });
  });

  it("makes no pass when nothing is unsent", async () => {
    const queue = fakeQueue(0, 50, 0);
    const result = await deliverUntilSent(queue);
    assert.equal(result.passes, 0);
  });

  it("keeps going past 50 older emails until the own ones are sent", async () => {
    const queue = fakeQueue(120, 50);
    const result = await deliverUntilSent(queue);
    assert.deepEqual(result, { code: 0, passes: 3, unsent: 0, ahead: 0 });
  });

  it("stops after 5 passes and reports how many older emails are still ahead", async () => {
    const queue = fakeQueue(6600, 50);
    const result = await deliverUntilSent(queue);
    assert.equal(result.passes, 5);
    assert.equal(result.unsent, 2);
    assert.equal(result.ahead, 6600 - 250);
  });

  it("stops at the time limit", async () => {
    const queue = fakeQueue(6600, 50);
    let clock = 0;
    const result = await deliverUntilSent({
      ...queue,
      now: () => clock,
      deliverPass: async () => {
        clock += 10_000;
        return queue.deliverPass();
      },
    });
    assert.equal(result.passes, 2);
    assert.equal(result.unsent, 2);
  });

  it("ends on the first failing pass and returns its code", async () => {
    const queue = fakeQueue(500, 50);
    const result = await deliverUntilSent({ ...queue, deliverPass: async () => 1 });
    assert.equal(result.code, 1);
    assert.equal(result.passes, 1);
  });
});
