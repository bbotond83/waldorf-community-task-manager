import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { createAdminAccess } from "../../src/identity/admin-client.ts";
import { openIdentityDatabase } from "./identity-support.ts";
import { serviceKey, stackSettings } from "./stack-support.ts";

/**
 * The character rule (a letter and a digit) is enforced by the sign-in service itself (config.toml). The lockout
 * used to be tested here through a database hook; it now lives in the app (identity-lockout.test.ts).
 */
const SCHEMA = "public";
const settings = stackSettings();
const apiUrl = settings.apiUrl.replace(/\/$/, "");

describe("the sign-in service's own password character rule", () => {
  let db: pg.Client;
  const admin = createAdminAccess({ url: apiUrl, serviceKey: serviceKey(), schema: SCHEMA });

  before(async () => {
    db = await openIdentityDatabase(SCHEMA);
  });
  after(async () => {
    await db.end();
  });
  it("makes the service itself require a letter and a digit in every new password", async () => {
    for (const bad of ["abcdefgh", "12345678"]) {
      const created = await admin.createUser({
        email: `${SCHEMA}.req-${randomBytes(3).toString("hex")}@example.test`,
        password: bad,
        invitationId: "hook-test",
      });
      assert.ok(
        !created.ok && created.kind === "rejected" && created.code === "weak_password",
        bad,
      );
    }
  });
});
