import { NextResponse } from "next/server";
import { composeRuntime } from "../../../src/runtime/composition";
import { getReadinessProbe } from "../../../src/runtime/database/readiness-probe";

export const dynamic = "force-dynamic";

/**
 * The readiness address: the configuration is valid and the database answers that the migrations are applied.
 * The answer names no server text: `database` is `ok` or `unavailable` (a timeout counts as unavailable), so the
 * address is safe to expose to the uptime check and the smoke check. The marker stays for the start smoke.
 */
export async function GET() {
  const composition = await composeRuntime();
  if (!composition.ok) {
    return NextResponse.json(
      { status: "not-ready", code: composition.error.code },
      { status: 503 },
    );
  }

  const database = await getReadinessProbe().check();
  if (database !== "ok") {
    return NextResponse.json({ status: "not-ready", database: "unavailable" }, { status: 503 });
  }

  return NextResponse.json({
    status: "ready",
    marker: "waldorf-local-ready",
    database: "ok",
  });
}
