/**
 * The pending erasures on the data protection page (data safety U2, BR5.7): the list, its empty state and the retry
 * answer. What the database and the runner do is covered by tests/database/sign-in-erasure.test.ts,
 * src/identity/erasures.test.ts and tests/integration/removal.test.tsx; here only the screen.
 */
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingErasureModel } from "../../src/application/index.ts";
import { requestWorld } from "../support/request-world.ts";

vi.mock("server-only", () => ({}));
vi.mock("../../app/_identity/production-request.ts", async () =>
  (await import("../support/request-world.ts")).requestWorldModule(),
);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error("REDIRECT:" + path);
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const ERASURE_A = "eeeeeeee-0000-4000-8000-00000000000a";
const ERASURE_B = "eeeeeeee-0000-4000-8000-00000000000b";

const pending = (overrides: Partial<PendingErasureModel> = {}): PendingErasureModel => ({
  erasureId: ERASURE_A,
  reason: "family_anonymised",
  createdAt: "2026-12-01T10:00:00+00:00",
  attempts: 2,
  lastAttemptAt: "2026-12-01T10:05:00+00:00",
  lastFailure: "rejected",
  lastStatus: 403,
  ...overrides,
});

async function renderPage(): Promise<HTMLElement> {
  const page = (await import("../../app/admin/adatvedelem/page.tsx")).default as (input: {
    searchParams: Promise<Record<string, string>>;
  }) => Promise<ReactNode>;
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(await page({ searchParams: Promise.resolve({}) }));
  return host;
}

beforeEach(() => {
  requestWorld.reset();
  requestWorld.signIn("super_admin");
});

describe("the pending erasure list (BR5.7)", () => {
  it("lists reason, date, tries and the last failure with a retry per row, and no address", async () => {
    requestWorld.ports.admin.pendingErasures = [
      pending(),
      pending({
        erasureId: ERASURE_B,
        reason: "parent_removed",
        attempts: 0,
        lastAttemptAt: null,
        lastFailure: null,
        lastStatus: null,
      }),
    ];
    const doc = await renderPage();
    const first = doc.querySelector(`[data-testid="admin-erasure-${ERASURE_A}"]`)!;
    expect(first.textContent).toContain("Család anonimizálva");
    expect(first.textContent).toContain("2026. 12. 01. 11:00");
    expect(first.textContent).toContain("A szolgáltatás elutasította (403)");
    expect(first.querySelector<HTMLInputElement>('input[name="idempotencyKey"]')!.value).toBe(
      `erasure-${ERASURE_A}-2`,
    );
    expect(first.querySelector<HTMLInputElement>('input[name="erasureId"]')!.value).toBe(ERASURE_A);
    const second = doc.querySelector(`[data-testid="admin-erasure-${ERASURE_B}"]`)!;
    expect(second.textContent).toContain("Szülő eltávolítva");
    expect(second.textContent).toContain("Még nem volt próbálkozás");
    expect(
      doc.querySelectorAll('form[data-testid^="admin-erasure-retry-"] button[type="submit"]'),
    ).toHaveLength(2);
    expect(doc.querySelector('[data-testid="admin-erasures"]')!.textContent).not.toMatch(/@/);
  });

  it("says when nothing is pending, and offers no retry", async () => {
    const doc = await renderPage();
    expect(doc.querySelector('[data-testid="admin-erasure-empty"]')!.textContent).toBe(
      "Nincs függő címtörlés.",
    );
    expect(doc.querySelectorAll('form[data-testid^="admin-erasure-retry-"]')).toHaveLength(0);
  });

  it("shows an error, not an empty list, when the list cannot be read", async () => {
    vi.spyOn(requestWorld.ports.admin, "execute").mockImplementation(async (input) =>
      input.operation === "lifecycle.erasures"
        ? ({ state: "conflict", code: "UNEXPECTED" } as never)
        : ({ state: "empty" } as never),
    );
    const doc = await renderPage();
    const section = doc.querySelector('[data-testid="admin-erasures"]')!;
    expect(section.querySelector('[role="alert"]')!.textContent).toBe("Hiba történt.");
    expect(section.querySelector('[data-testid="admin-erasure-empty"]')).toBeNull();
  });

  it("a retry of a listed erasure answers erased and the row leaves the list", async () => {
    requestWorld.ports.admin.pendingErasures = [pending()];
    const { retryErasureAction } = await import("../../app/admin/advanced-actions.ts");
    const data = new FormData();
    data.set("erasureId", ERASURE_A);
    data.set("idempotencyKey", `erasure-${ERASURE_A}-2`);
    expect(await retryErasureAction({ state: "initial" }, data)).toMatchObject({
      state: "success",
      message: "A bejelentkezési cím törölve.",
    });
    const doc = await renderPage();
    expect(doc.querySelector(`[data-testid="admin-erasure-${ERASURE_A}"]`)).toBeNull();
  });

  it("refuses a retry for a signed-out caller", async () => {
    requestWorld.reset();
    const { retryErasureAction } = await import("../../app/admin/advanced-actions.ts");
    const data = new FormData();
    data.set("erasureId", ERASURE_A);
    data.set("idempotencyKey", `erasure-${ERASURE_A}-0`);
    expect((await retryErasureAction({ state: "initial" }, data)).state).toBe("denied");
  });
});
