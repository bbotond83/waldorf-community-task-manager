import assert from "node:assert/strict";
import { it } from "node:test";
// Node's native runner loads this small executable adapter as an ES module.
// @ts-expect-error The adapter is JavaScript and the project intentionally does not type-check JS.
import { loopbackDockerArguments } from "./docker-shim.mjs";

it("adds explicit loopback binding to QA container creation, including when a network default is ignored", () => {
  const args = [
    "create",
    "--name",
    "supabase_db_waldorf-independent-qa",
    "-p",
    "55322:5432",
    "postgres",
  ];
  assert.deepEqual(loopbackDockerArguments(args), [
    "create",
    "--name",
    "supabase_db_waldorf-independent-qa",
    "-p",
    "127.0.0.1:55322:5432",
    "postgres",
  ]);
  assert.equal(args[4], "55322:5432");
});
it("refuses creating a developer container and publishing a developer or arbitrary port", () => {
  assert.throws(() =>
    loopbackDockerArguments([
      "create",
      "--name",
      "supabase_db_waldorf-community-task-manager",
      "postgres",
    ]),
  );
  for (const binding of ["54322:5432", "0.0.0.0:55322:5432", "9999:5432", "[::]:55322:5432"]) {
    assert.throws(() =>
      loopbackDockerArguments([
        "create",
        "--name",
        "supabase_db_waldorf-independent-qa",
        "-p",
        binding,
        "postgres",
      ]),
    );
  }
});
