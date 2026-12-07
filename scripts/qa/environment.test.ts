import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertQaBindings,
  assertQaConfig,
  assertQaEnvironment,
  cleanProcessEnvironment,
  type QaConfig,
} from "./environment.ts";

const config: QaConfig = {
  schemaVersion: 1,
  sourceSha: "a".repeat(40),
  projectId: "waldorf-independent-qa",
  network: "waldorf-independent-qa",
  schema: "worker_1",
  ports: { api: 55321, database: 55322, mail: 55324, smtp: 55325, app: 3200 },
};
const values = {
  SUPABASE_URL: "http://127.0.0.1:55321",
  DATABASE_URL: "postgresql://postgres@127.0.0.1:55322/postgres",
  APP_PUBLIC_URL: "http://127.0.0.1:3200",
  DATABASE_SCHEMA: "worker_1",
  APP_HOST: "127.0.0.1",
  APP_PORT: "3200",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "55325",
  SUPABASE_ANON_KEY: "invented",
  SUPABASE_SERVICE_ROLE_KEY: "invented",
  APP_SESSION_SECRET: "invented",
  FAMILY_FINGERPRINT_KEY: "invented",
};

describe("independent QA target boundary", () => {
  it("accepts only the dedicated local stack", () => {
    assert.doesNotThrow(() => assertQaConfig(config));
    assert.doesNotThrow(() => assertQaEnvironment(config, values));
  });
  it("refuses the developer database, a hosted URL and connection-redirection parameters", () => {
    for (const database of [
      "postgresql://postgres@127.0.0.1:54322/postgres",
      "postgresql://postgres@example.test:55322/postgres",
      "postgresql://postgres@127.0.0.1:55322/postgres?host=example.test",
    ])
      assert.throws(() => assertQaEnvironment(config, { ...values, DATABASE_URL: database }));
  });
  it("refuses mismatched API, mail, app and schema targets independently", () => {
    for (const override of [
      { SUPABASE_URL: "http://127.0.0.1:54321" },
      { SMTP_PORT: "54325" },
      { SMTP_HOST: "smtp.example.test" },
      { APP_PUBLIC_URL: "http://127.0.0.1:3000" },
      { DATABASE_SCHEMA: "public" },
      { SUPABASE_SERVICE_ROLE_KEY: "" },
    ])
      assert.throws(() => assertQaEnvironment(config, { ...values, ...override }));
  });
  it("refuses changing the QA configuration to the developer project or ports", () => {
    assert.throws(() => assertQaConfig({ ...config, projectId: "waldorf-community-task-manager" }));
    assert.throws(() => assertQaConfig({ ...config, ports: { ...config.ports, database: 54322 } }));
    assert.throws(() => assertQaConfig({ ...config, sourceSha: "main" }));
  });
  it("requires every published service and rejects all-interface bindings", () => {
    const ports = Object.fromEntries(
      [55321, 55322, 55324, 55325].map((port) => [
        String(port),
        [{ HostIp: "127.0.0.1", HostPort: String(port) }],
      ]),
    );
    assert.doesNotThrow(() => assertQaBindings(config, [ports]));
    for (const HostIp of ["0.0.0.0", "::", "", "192.0.2.1"]) {
      assert.throws(() =>
        assertQaBindings(config, [{ ...ports, "55322": [{ HostIp, HostPort: "55322" }] }]),
      );
    }
    assert.throws(() => assertQaBindings(config, []));
    assert.throws(() =>
      assertQaBindings(config, [
        { ...ports, "54322": [{ HostIp: "127.0.0.1", HostPort: "54322" }] },
      ]),
    );
  });
  it("does not inherit developer/hosted credentials, preload hooks or test selectors", () => {
    const env = cleanProcessEnvironment(
      {
        PATH: "/bin",
        HOME: "/tmp/example",
        DATABASE_URL: "developer-target",
        SUPABASE_SERVICE_ROLE_KEY: "developer-key",
        SUPABASE_ACCESS_TOKEN: "hosted-token",
        NODE_OPTIONS: "--require unsafe-hook",
        VERIFY_PART: "checks",
        PGHOST: "other-target",
      },
      values,
    );
    assert.equal(env.DATABASE_URL, values.DATABASE_URL);
    assert.equal(env.SUPABASE_SERVICE_ROLE_KEY, "invented");
    for (const key of ["NODE_OPTIONS", "SUPABASE_ACCESS_TOKEN", "VERIFY_PART", "PGHOST"]) {
      assert.equal(env[key], undefined);
    }
    assert.equal(env.PATH, "/bin");
    assert.equal(env.HOME, "/tmp/example");
  });
});
