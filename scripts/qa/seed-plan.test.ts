import assert from "node:assert/strict";
import test from "node:test";
import { QA_ACTOR_TAGS, QA_SEED_SIZE, actorsFor, seedArguments } from "./seed-plan.ts";

test("the QA stack seeds the large set", () => {
  assert.equal(QA_SEED_SIZE, "large");
  const args = seedArguments("worker_1");
  assert.deepEqual(args.slice(0, 4), [
    "--experimental-strip-types",
    "scripts/db/seed.ts",
    "--schema",
    "worker_1",
  ]);
  assert.ok(args.includes("--large"));
});

test("the small set is seeded without the large flag", () => {
  assert.ok(!seedArguments("worker_1", "small").includes("--large"));
});

test("the actor list is built for the same size the seed loads", () => {
  const asked: string[] = [];
  const fixture = {
    seedAccount(schema: string, tag: string, size: string) {
      asked.push(size);
      return { schema, tag };
    },
  };
  const actors = actorsFor(fixture, "worker_1");
  assert.deepEqual(Object.keys(actors), [...QA_ACTOR_TAGS]);
  assert.deepEqual(
    [...new Set(asked)],
    [seedArguments("worker_1").includes("--large") ? "large" : "small"],
  );
});
