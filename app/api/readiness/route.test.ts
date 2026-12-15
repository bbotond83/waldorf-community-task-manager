import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const probe = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("../../../src/runtime/database/readiness-probe", () => ({
  getReadinessProbe: () => probe,
}));

import { GET } from "./route";

const VALID = {
  APP_SESSION_SECRET: "invented".repeat(6),
  SUPABASE_URL: "https://invented.invalid",
  SUPABASE_ANON_KEY: "invented".repeat(6),
};

beforeEach(() => {
  for (const [name, value] of Object.entries(VALID)) vi.stubEnv(name, value);
});
afterEach(() => {
  vi.unstubAllEnvs();
  probe.check.mockReset();
});

describe("readiness route (NFR4.9)", () => {
  it("is ready with the marker and database ok when the probe says ok", async () => {
    probe.check.mockResolvedValue("ok");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ready",
      marker: "waldorf-local-ready",
      database: "ok",
    });
  });

  it("keeps the configuration error code and does not ask the database when the configuration is invalid", async () => {
    vi.stubEnv("APP_SESSION_SECRET", "short");
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "not-ready",
      code: "CONFIG_PRODUCTION_INVALID",
    });
    expect(probe.check).not.toHaveBeenCalled();
  });

  it("answers 503 database unavailable when the probe says unavailable", async () => {
    probe.check.mockResolvedValue("unavailable");
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "not-ready", database: "unavailable" });
  });

  it("answers 503 database unavailable when the probe times out", async () => {
    probe.check.mockResolvedValue("timeout");
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "not-ready", database: "unavailable" });
  });

  it("holds only the allowed fields and no server text", async () => {
    const allowed = new Set(["status", "marker", "database", "code"]);
    for (const answer of ["ok", "unavailable", "timeout"]) {
      probe.check.mockResolvedValue(answer);
      const body = (await (await GET()).json()) as Record<string, unknown>;
      for (const key of Object.keys(body)) expect(allowed.has(key), key).toBe(true);
      expect(JSON.stringify(body)).not.toMatch(/invented|secret|error|migration/i);
    }
  });
});
