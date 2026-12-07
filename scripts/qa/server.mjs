import { spawn } from "node:child_process";
import { join } from "node:path";

// Keep a supervisor with a stable command line: Next.js changes its own process title.
// cli.ts verifies this script, the exact snapshot path and the workspace owner before stopping it.
const [app, port, owner] = process.argv.slice(2);
if (!app || port !== "3200" || !/^[a-f0-9]{64}$/.test(owner ?? "")) process.exit(1);
const child = spawn(
  process.execPath,
  [
    join(app, "node_modules/next/dist/bin/next"),
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    port,
  ],
  {
    cwd: app,
    env: process.env,
    stdio: "inherit",
  },
);
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", () => process.exit(1));
child.on("exit", (code) => process.exit(code ?? 1));
