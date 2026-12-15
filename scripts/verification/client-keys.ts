import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { runAsCommand } from "../db/common.ts";

/**
 * The client-file key scan (free hosting, NFR2.2, security-design R-01). The sign-in public key and the service key are
 * server settings, never `NEXT_PUBLIC_`; this check proves it on every build. After the production build it scans the
 * browser files (`.next/static`) for:
 *
 * - the unique marker values the CI build jobs use as placeholder Supabase keys (`CI_KEY_MARKERS`);
 * - the actual key values of the build's own environment (`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
 *   `APP_SESSION_SECRET`), so a leak of a real local key fails too;
 * - anything shaped like a JWT (`eyJ` followed by two dot-separated segments);
 * - the `sb_publishable_` and `sb_secret_` key prefixes.
 *
 * Any match fails. A finding names the file and the kind of match, never the value. An empty or missing folder fails
 * too, so the scan can never pass by looking at nothing.
 */
export const CI_KEY_MARKERS: readonly string[] = [
  "ci-marker-supabase-public-key-4f9a2c71",
  "ci-marker-supabase-service-key-8d3e06b5",
];
const SECRET_VARIABLES = ["SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "APP_SESSION_SECRET"];
const MIN_VALUE_LENGTH = 16;
const JWT_SHAPE = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/;
const KEY_PREFIXES = ["sb_publishable_", "sb_secret_"];

export type ClientKeyScan = { findings: string[]; scanned: number };

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(directory, entry.name)) : [join(directory, entry.name)],
  );
}

export function scanClientKeys(options: {
  directory: string;
  environment?: Readonly<Record<string, string | undefined>>;
}): ClientKeyScan {
  const { directory } = options;
  let exists = false;
  try {
    exists = statSync(directory).isDirectory();
  } catch {
    exists = false;
  }
  const files = exists ? filesUnder(directory) : [];
  if (files.length === 0) {
    return { findings: ["no browser files to scan: run the production build first"], scanned: 0 };
  }
  const values = SECRET_VARIABLES.map((name) => options.environment?.[name]?.trim() ?? "").filter(
    (value) => value.length >= MIN_VALUE_LENGTH,
  );
  const findings: string[] = [];
  for (const path of files.sort()) {
    const text = readFileSync(path, "utf8");
    const name = relative(directory, path);
    if (CI_KEY_MARKERS.some((marker) => text.includes(marker)))
      findings.push(`${name} contains a CI key marker`);
    if (values.some((value) => text.includes(value)))
      findings.push(`${name} contains a key value of the build environment`);
    if (JWT_SHAPE.test(text)) findings.push(`${name} contains a JWT-shaped string`);
    for (const prefix of KEY_PREFIXES) {
      if (text.includes(prefix)) findings.push(`${name} contains a ${prefix} key`);
    }
  }
  return { findings, scanned: files.length };
}

export async function main(
  directory = resolve(process.cwd(), ".next/static"),
  environment: Readonly<Record<string, string | undefined>> = process.env,
  log: (line: string) => void = (line) => console.log(line),
): Promise<number> {
  const result = scanClientKeys({ directory, environment });
  if (result.findings.length > 0) {
    for (const finding of result.findings) log(`CLIENT_KEYS_FOUND ${finding}`);
    return 1;
  }
  log(`CLIENT_KEYS_OK scanned ${result.scanned} browser files`);
  return 0;
}

await runAsCommand(import.meta, () => main());
