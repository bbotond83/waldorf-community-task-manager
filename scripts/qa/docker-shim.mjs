import { spawnSync } from "node:child_process";
import { isAbsolute } from "node:path";

/** The pinned Supabase CLI builds `docker create -p host:container` arguments. Make the
 * host address explicit; Docker Desktop did not honor the network's default binding. */
export function loopbackDockerArguments(input) {
  const args = [...input];
  if (!["create", "run"].includes(args[0])) return args;
  const nameIndex = args.indexOf("--name");
  const name = nameIndex >= 0 ? args[nameIndex + 1] : undefined;
  if (!/^supabase_(db|auth|rest|kong|inbucket|mailpit)_waldorf-independent-qa$/.test(name ?? "")) {
    throw new Error("QA_DOCKER_CREATE_REFUSED: only dedicated QA service containers are allowed");
  }
  for (let index = 0; index < args.length; index++) {
    if (!["-p", "--publish"].includes(args[index])) continue;
    const binding = /^(?:127\.0\.0\.1:)?(55321|55322|55324|55325):(\d+)(\/tcp)?$/.exec(
      args[index + 1] ?? "",
    );
    if (!binding) throw new Error("QA_DOCKER_PORT_REFUSED: only known QA ports may be published");
    args[index + 1] = `127.0.0.1:${binding[1]}:${binding[2]}${binding[3] ?? ""}`;
    index++;
  }
  return args;
}

export function main(args) {
  const binary = process.env.WALDORF_QA_DOCKER;
  if (!binary || !isAbsolute(binary)) throw new Error("QA_DOCKER_BINARY_MISSING");
  const result = spawnSync(binary, loopbackDockerArguments(args), {
    env: process.env,
    stdio: "inherit",
  });
  process.exitCode = result.status ?? 1;
}
