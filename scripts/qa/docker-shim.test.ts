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
const oneOff = [
  "run",
  "--rm",
  "--network",
  "waldorf-independent-qa",
  "-e",
  "GOTRUE_DB_DATABASE_URL",
  "--label",
  "com.supabase.cli.project=waldorf-independent-qa",
  "public.ecr.aws/supabase/gotrue:v2.197.0",
  "gotrue",
  "migrate",
];
it("allows the CLI's unnamed one-off setup task on the QA network when it publishes no port", () => {
  assert.deepEqual(loopbackDockerArguments(oneOff), oneOff);
});
it("refuses a one-off task that publishes a port, leaves the QA network or project, or is not a Supabase image", () => {
  const variants = [
    [...oneOff.slice(0, 2), "-p", "55322:5432", ...oneOff.slice(2)],
    [...oneOff.slice(0, 2), "--publish-all", ...oneOff.slice(2)],
    oneOff.map((arg) => (arg === "waldorf-independent-qa" ? "bridge" : arg)),
    oneOff.map((arg) =>
      arg === "com.supabase.cli.project=waldorf-independent-qa"
        ? "com.supabase.cli.project=waldorf-community-task-manager"
        : arg,
    ),
    oneOff.map((arg) => (arg.startsWith("public.ecr.aws/supabase/") ? "alpine" : arg)),
    oneOff.filter((arg) => arg !== "--rm"),
  ];
  for (const args of variants) assert.throws(() => loopbackDockerArguments(args));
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
