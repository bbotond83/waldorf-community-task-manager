import assert from "node:assert/strict";
import test from "node:test";
import { RESTORE_WINDOW_TEXTS, SIGNUP_BLOCK_TEXTS, signupBlockText } from "./copy.ts";

test("QA-36-01: each sign-up reason has its own Hungarian line, in the database's order (FR1.2)", () => {
  assert.deepEqual(
    ["event_cancelled", "started", "closed", "rota_managed", "ineligible"].map(signupBlockText),
    [
      "Az eseményt lemondták.",
      "A feladat már elkezdődött.",
      "A jelentkezés lezárult.",
      "Ezt a feladatot beosztás alapján osztjuk ki.",
      "A családod most nem jelentkezhet erre a feladatra.",
    ],
  );
});

test("QA-36-01: a missing, unknown or inherited reason gets the general line", () => {
  for (const reason of [undefined, "a_new_reason", "toString", "fallback"]) {
    assert.equal(signupBlockText(reason), SIGNUP_BLOCK_TEXTS.fallback, String(reason));
  }
});

test("QA-36-07: the archive detail and the restore refusal name the 30-day window (FR7.3, FR7.5)", () => {
  assert.equal(RESTORE_WINDOW_TEXTS.passed, "A 30 napos visszaállítási idő lejárt.");
  assert.equal(
    RESTORE_WINDOW_TEXTS.refused,
    "A 30 napos visszaállítási idő lejárt, a család nem állítható vissza.",
  );
});
