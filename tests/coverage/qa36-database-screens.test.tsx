import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminItemModel, DutyDetailModel, SignupBlock } from "../../src/application/index.ts";
import { requestWorld } from "../support/request-world.ts";

/**
 * QA-36-01 and QA-36-07 on the screens: a duty the family cannot sign up for shows a disabled sign-up button with
 * the reason, and an archived family past the 30-day window shows no Restore button. The pages are rendered with the
 * real facades over port doubles; the database's side is covered by tests/database/qa36-*. Names are invented.
 */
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

beforeEach(() => requestWorld.reset());
afterEach(() => vi.restoreAllMocks());

const props = (id: string) => ({
  params: Promise.resolve({ id }),
  searchParams: Promise.resolve({}),
});
type Page = (input: ReturnType<typeof props>) => ReactNode | Promise<ReactNode>;
async function render(path: string, id: string): Promise<HTMLElement> {
  const page = (await import(path)).default as unknown as Page;
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(await page(props(id)));
  return holder;
}
const byId = (root: HTMLElement, id: string) => root.querySelector(`[data-testid="${id}"]`);

describe("the duty detail when the family cannot sign up (QA-36-01)", () => {
  const dutyPage = (id: string) => render("../../app/szulo/feladatok/[id]/page.tsx", id);

  function addDuty(id: string, state: DutyDetailModel["state"], signupBlock?: SignupBlock) {
    requestWorld.ports.parent.duties.set(id, {
      id,
      title: "Kitalált tavaszi kertrendezés",
      dueAt: "2026-04-18T09:00:00+02:00",
      location: "Óvodaudvar",
      state,
      version: 2,
      ...(signupBlock ? { signupBlock } : {}),
    });
  }

  it.each([
    ["event_cancelled", "Az eseményt lemondták."],
    ["started", "A feladat már elkezdődött."],
    ["closed", "A jelentkezés lezárult."],
    ["rota_managed", "Ezt a feladatot beosztás alapján osztjuk ki."],
  ] as const)(
    "shows the sign-up button disabled with the reason for %s",
    async (reason, sentence) => {
      requestWorld.signIn("parent");
      addDuty("duty-closed", "closed", reason);
      const page = await dutyPage("duty-closed");
      const button = byId(page, "signup-blocked-button")!;
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("type")).toBe("button");
      expect(button.textContent).toBe("Jelentkezem");
      expect(button.closest("form")).toBeNull();
      const note = byId(page, "duty-closed-state")!;
      expect(note.textContent).toBe(sentence);
      expect(button.getAttribute("aria-describedby")).toBe(note.id);
      expect(byId(page, "signup-form")).toBeNull();
      expect(page.querySelector('input[name="idempotencyKey"]')).toBeNull();
    },
  );

  it("says the family cannot sign up now when it is not eligible, also when no reason came", async () => {
    requestWorld.signIn("parent");
    addDuty("duty-ineligible-reason", "ineligible", "ineligible");
    const withReason = await dutyPage("duty-ineligible-reason");
    expect(byId(withReason, "duty-ineligible-state")?.textContent).toBe(
      "A családod most nem jelentkezhet erre a feladatra.",
    );
    expect(byId(withReason, "signup-blocked-button")?.getAttribute("aria-disabled")).toBe("true");
    const withoutReason = await dutyPage("duty-ineligible");
    expect(byId(withoutReason, "duty-ineligible-state")?.textContent).toBe(
      "A családod most nem jelentkezhet erre a feladatra.",
    );
  });

  it("says the general sentence for a closed duty whose reason is missing", async () => {
    requestWorld.signIn("parent");
    addDuty("duty-closed", "closed");
    expect(byId(await dutyPage("duty-closed"), "duty-closed-state")?.textContent).toBe(
      "Erre a feladatra most nem lehet jelentkezni.",
    );
  });

  it("keeps the working sign-up form for an open duty and the full notice for a full one", async () => {
    requestWorld.signIn("parent");
    const open = await dutyPage("duty-garden");
    expect(byId(open, "signup-form")).not.toBeNull();
    expect(byId(open, "signup-blocked")).toBeNull();
    const full = await dutyPage("duty-full");
    expect(byId(full, "duty-full-state")).not.toBeNull();
    expect(byId(full, "signup-blocked")).toBeNull();
    expect(byId(full, "signup-form")).toBeNull();
  });

  it("shows no button to a visitor who is not signed in", async () => {
    addDuty("duty-closed", "closed", "started");
    const page = await dutyPage("duty-closed");
    expect(byId(page, "signup-blocked")).toBeNull();
    expect(byId(page, "signup-form")).toBeNull();
  });
});

describe("the archived family after the 30-day window (QA-36-07)", () => {
  const FAMILY = "aaaaaaaa-0000-4000-8000-0000000003f7";
  const archivePage = () => render("../../app/admin/archivum/[id]/page.tsx", FAMILY);

  function archived(extra: Partial<AdminItemModel> = {}, restoreAllowed?: boolean) {
    const data = {
      id: FAMILY,
      title: "Kitalált régi család",
      state: "archived",
      version: 3,
      kind: "family",
      details: {
        parents: [],
        children: [],
        groups: [],
        ...(restoreAllowed === undefined ? {} : { restoreAllowed }),
      },
      ...extra,
    } as AdminItemModel;
    const admin = requestWorld.ports.admin;
    const usual = admin.execute.bind(admin);
    vi.spyOn(admin, "execute").mockImplementation((async (input: Parameters<typeof usual>[0]) =>
      input.operation === "records.get" ? { state: "success", data } : usual(input)) as never);
  }

  it("shows no Restore button and says the window passed when the database refuses it", async () => {
    requestWorld.signIn("super_admin");
    archived({}, false);
    const page = await archivePage();
    expect(byId(page, "admin-record-restore-form")).toBeNull();
    expect(byId(page, "admin-family-restore-summary")).toBeNull();
    expect(byId(page, "admin-restore-window-passed")?.textContent).toBe(
      "A 30 napos visszaállítási idő lejárt.",
    );
  });

  it("keeps the Restore button and the summary inside the window", async () => {
    requestWorld.signIn("super_admin");
    archived({}, true);
    const page = await archivePage();
    expect(byId(page, "admin-record-restore-form")).not.toBeNull();
    expect(byId(page, "admin-family-restore-summary")).not.toBeNull();
    expect(byId(page, "admin-restore-window-passed")).toBeNull();
  });

  it("keeps the Restore button for a record the window does not apply to", async () => {
    requestWorld.signIn("super_admin");
    archived({ kind: "group", title: "Kitalált kerti kör" });
    const page = await archivePage();
    expect(byId(page, "admin-record-restore-form")).not.toBeNull();
    expect(byId(page, "admin-restore-window-passed")).toBeNull();
  });

  it("shows neither the button nor the notice to a group admin", async () => {
    requestWorld.signIn("group_admin");
    archived({}, false);
    const page = await archivePage();
    expect(byId(page, "admin-record-restore-form")).toBeNull();
    expect(byId(page, "admin-restore-window-passed")).toBeNull();
  });
});
