import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { requestWorld } from "../support/request-world.ts";

/**
 * QA-36-02, 03, 04 and 06 on the screens: the optional reason field, the reason and the urgent mark on the approvals,
 * and the data protection result line that outlives the family's form. Times are set against a fixed clock; names are
 * invented.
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
import { AdminMutationForm } from "../../app/admin/_components/AdminMutationForm.tsx";
import { MutationResultRegion } from "../../app/admin/_components/MutationResultRegion.tsx";

const NOW = new Date("2026-03-10T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const startsIn = (hours: number) => new Date(NOW.getTime() + hours * HOUR).toISOString();

beforeEach(() => {
  requestWorld.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const props = (id: string, query = {}) => ({
  params: Promise.resolve({ id }),
  searchParams: Promise.resolve(query),
});
type Page = (input: ReturnType<typeof props>) => ReactNode | Promise<ReactNode>;
const listPage = async () =>
  (await import("../../app/admin/jovahagyasok/page.tsx")).default as unknown as Page;
const detailPage = async () =>
  (await import("../../app/admin/jovahagyasok/[id]/page.tsx")).default as unknown as Page;

const approval = (id: string, hours: number, reason: string | null, state = "pending") => ({
  id,
  title: `Lemondási kérelem – ${id}`,
  state,
  version: 1,
  approval: { reason, submittedAt: startsIn(-24 * 5), taskStartsAt: startsIn(hours) },
});

/** The approvals the database returns for this administrator, newest first. */
function approvals(items: ReturnType<typeof approval>[]) {
  requestWorld.signIn("super_admin");
  vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({
    state: "success",
    data: { items },
  } as never);
}

/** Renders a page into a document so it can be queried by test id. */
async function show(page: Page, id = "") {
  document.body.innerHTML = renderToStaticMarkup(await page(props(id)));
}

it("the approvals header says the reason is on the request's detail (FR3.4)", async () => {
  approvals([approval("kerti", 72, "Elutazunk.")]);
  await show(await listPage());
  expect(screen.getByTestId("admin-approvals-intro")).toHaveTextContent(
    "A jogosult működési kör kérelmei. Az indoklást a kérelem részletei között látod.",
  );
  expect(document.body.textContent).not.toContain("védett indokok");
  // The reason is on the detail only, never on the list.
  expect(document.body.textContent).not.toContain("Elutazunk.");
});

it("marks only the requests with 48 hours or less left as urgent and lists them first (QA-36-04)", async () => {
  approvals([
    approval("hetvenketto", 72, null),
    approval("negyvenkilenc", 49, null),
    approval("negyvenhet", 47, null),
    approval("negyvennyolc", 48, null),
    approval("dontott", 2, null, "approved"),
  ]);
  await show(await listPage());
  const order = [...document.querySelectorAll("[data-testid^='admin-approvals-list-item-']")].map(
    (item) => item.getAttribute("data-testid")!.replace("admin-approvals-list-item-", ""),
  );
  expect(order).toEqual(["negyvenhet", "negyvennyolc", "hetvenketto", "negyvenkilenc", "dontott"]);
  expect(screen.getByTestId("admin-approvals-urgent-negyvenhet")).toHaveTextContent("Sürgős");
  expect(screen.getByTestId("admin-approvals-urgent-negyvennyolc")).toBeInTheDocument();
  for (const id of ["hetvenketto", "negyvenkilenc", "dontott"]) {
    expect(screen.queryByTestId(`admin-approvals-urgent-${id}`)).not.toBeInTheDocument();
  }
  // The mark is part of the card's link name, so it is read with the request.
  expect(screen.getByTestId("admin-approvals-list-open-negyvenhet")).toHaveTextContent("Sürgős");
});

it("the approval detail shows the parent's reason and the urgent mark (QA-36-03, QA-36-04)", async () => {
  approvals([approval("kerti", 10, "Beteg lett a gyerek.")]);
  await show(await detailPage(), "kerti");
  expect(screen.getByTestId("admin-approval-reason")).toHaveTextContent(
    "Indoklás: Beteg lett a gyerek.",
  );
  expect(screen.getByTestId("admin-approval-urgent")).toHaveTextContent("Sürgős");
  expect(document.body.textContent).not.toContain("személyes adatot nem");
});

it("the approval detail says when no reason was given and is not urgent with 49 hours left (FR3.2)", async () => {
  approvals([approval("kerti", 49, null)]);
  await show(await detailPage(), "kerti");
  expect(screen.getByTestId("admin-approval-reason")).toHaveTextContent(
    "Indoklás: Nem adott meg indoklást.",
  );
  expect(screen.queryByTestId("admin-approval-urgent")).not.toBeInTheDocument();
});

it("a request whose duty started 1 minute ago is not urgent on the detail (FR4.4)", async () => {
  approvals([approval("kerti", -1 / 60, null)]);
  await show(await detailPage(), "kerti");
  expect(screen.queryByTestId("admin-approval-urgent")).not.toBeInTheDocument();
});

it("an administrator who may not decide the request sees no reason (FR3.3)", async () => {
  requestWorld.signIn("super_admin");
  vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({ state: "denied" } as never);
  await show(await detailPage(), "kerti");
  expect(screen.queryByTestId("admin-approval-reason")).not.toBeInTheDocument();
});

it("the cancellation reason field is optional and keeps its limit and label (QA-36-02)", async () => {
  requestWorld.signIn("parent");
  const page = (await import("../../app/szulo/feladatok/[id]/lemondas/page.tsx"))
    .default as unknown as Page;
  await show(page, "duty-assigned");
  const field = screen.getByTestId("cancellation-reason-input");
  expect(field).not.toBeRequired();
  expect(field).toHaveAttribute("maxlength", "500");
  expect(screen.getByLabelText("Indoklás")).toBe(field);
  expect(screen.getByText(/Az indoklás nem kötelező/)).toBeInTheDocument();
});

// ------------------------------------------------------------------ QA-36-06: the result outlives the form

it("a form that reports outside puts its success in the page region, which stays after the form is gone", async () => {
  vi.useRealTimers();
  const action = vi.fn(async () => ({ state: "success" as const, message: "Bükkfa család: törölve" }));
  const page = (withForm: boolean) => (
    <MutationResultRegion testId="result">
      {withForm ? (
        <AdminMutationForm action={action} submitLabel="Törlés" testId="run" resultOutside>
          <input name="familyName" defaultValue="Bükkfa család" />
        </AdminMutationForm>
      ) : (
        <p>Nincs életciklus-jelölt.</p>
      )}
    </MutationResultRegion>
  );
  const { rerender } = render(page(true));
  expect(screen.getByTestId("result")).toHaveAttribute("role", "status");
  expect(screen.queryByTestId("result-message")).not.toBeInTheDocument();
  fireEvent.submit(screen.getByTestId("run"));
  await waitFor(() =>
    expect(screen.getByTestId("result-message")).toHaveTextContent("Bükkfa család: törölve"),
  );
  // The success is shown once, outside the form.
  expect(screen.queryByTestId("run-state-success")).not.toBeInTheDocument();
  // The family leaves the list: the form is gone, the line stays.
  rerender(page(false));
  expect(screen.queryByTestId("run")).not.toBeInTheDocument();
  expect(screen.getByTestId("result-message")).toHaveTextContent("Bükkfa család: törölve");
});

it("a refusal stays in the form and leaves the page region empty", async () => {
  vi.useRealTimers();
  render(
    <MutationResultRegion testId="result">
      <AdminMutationForm
        action={async () => ({ state: "invalidated", message: "A jelölt állapota megváltozott." })}
        submitLabel="Törlés"
        testId="run"
        resultOutside
      >
        <span />
      </AdminMutationForm>
    </MutationResultRegion>,
  );
  fireEvent.submit(screen.getByTestId("run"));
  await waitFor(() =>
    expect(screen.getByTestId("run-state-invalidated")).toHaveTextContent(
      "A jelölt állapota megváltozott.",
    ),
  );
  expect(screen.queryByTestId("result-message")).not.toBeInTheDocument();
});

it("without a region around it the form shows its own success, as before", async () => {
  vi.useRealTimers();
  render(
    <AdminMutationForm
      action={async () => ({ state: "success", message: "Kész." })}
      submitLabel="Mentés"
      testId="plain"
      resultOutside
    >
      <span />
    </AdminMutationForm>,
  );
  fireEvent.submit(screen.getByTestId("plain"));
  await waitFor(() => expect(screen.getByTestId("plain-state-success")).toHaveTextContent("Kész."));
});

it("the data protection page carries the family name in each run form and has the result region", async () => {
  requestWorld.signIn("super_admin");
  const page = (await import("../../app/admin/adatvedelem/page.tsx"))
    .default as unknown as (input: {
    searchParams: Promise<Record<string, string>>;
  }) => Promise<ReactNode>;
  document.body.innerHTML = renderToStaticMarkup(await page({ searchParams: Promise.resolve({}) }));
  expect(screen.getByTestId("admin-lifecycle-result")).toHaveAttribute("role", "status");
  const names = [...document.querySelectorAll<HTMLInputElement>("input[name='familyName']")];
  expect(names.length).toBeGreaterThan(0);
  for (const input of names) expect(input.value).not.toBe("");
});
