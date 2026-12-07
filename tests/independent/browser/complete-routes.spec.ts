import { readdirSync } from "node:fs";
import { join } from "node:path";
import { devices, expect, test as base, type Page } from "@playwright/test";
import { APP } from "../../../scripts/qa/cli.ts";
import { accepted, command, nearDate, rpc, version } from "../support/full-target.ts";
import {
  dutyFixture,
  familyFixture,
  marker,
  member,
  one,
  removeFamily,
} from "../support/pilot-fixtures.ts";
import { actor, pilotDb, session } from "../support/pilot-target.ts";

function routePatterns(path: string, prefix = ""): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory())
      return routePatterns(join(path, entry.name), `${prefix}/${entry.name}`);
    return ["page.tsx", "route.ts"].includes(entry.name) ? [prefix || "/"] : [];
  });
}

const allRoutes = routePatterns(join(APP, "app")).sort();
const access = /^(Nincs jogosultság|Hozzáférés megtagadva)$/i;
const noModel = /^(Nem található|Nincs ilyen .+|Valami hiba történt|Az oldal nem érhető el)[.!]?$/i;
const entries = [
  ["administrator", ["admin"], "super-admin"],
  ["parent", ["szulo"], "parent-1"],
  ["teacher", ["teacher", "munkatars"], "teacher-1"],
  ["public", ["", "api"], undefined],
] as const;

type Fixture = Awaited<ReturnType<typeof fixtures>>;
async function fixtures(admin: Page) {
  const db = await pilotDb();
  try {
    const parent = await member(db, "parent-1");
    const coord = await member(db, "group-admin-1");
    const grant = await one(
      db,
      "select scope_id from app_role_grants where subject_id=$1 and role='group_admin' and revoked_at is null",
      [coord.account_id],
    );
    const family = await familyFixture(db, 2);
    const archived = await familyFixture(db);
    const separateParentFamily = await familyFixture(db, 2);
    const task = await dutyFixture(db, { group: grant.scope_id, family: parent.family_id });
    const published = await one(
      db,
      `select t.id from tasks t join assignments a on a.task_id=t.id join rota_weeks w on w.id=t.origin_id
      join rota_plans p on p.id=w.plan_id where a.family_id=$1 and a.status='active' and t.origin_kind='rota_week'
      and p.status='published' and t.starts_at>now() order by t.starts_at limit 1`,
      [parent.family_id],
    );
    const key = (name: string, fields: Record<string, unknown>) =>
      rpc(admin, name, command(fields)).then(accepted);
    const ev = await key("event_save", {
      p_event: {
        title: marker(),
        group_id: grant.scope_id,
        starts_at: nearDate(8),
        ends_at: nearDate(8.15),
        location: "QA terem",
        status: "planned",
        food_signup_on: true,
      },
    });
    const community = await key("event_save", {
      p_event: {
        title: marker(),
        starts_at: nearDate(9),
        ends_at: nearDate(9.15),
        location: "QA terem",
        status: "planned",
        food_signup_on: true,
      },
    });
    const groupTodo = await key("todo_task_save", {
      p_task: { topic: marker(), owner_group_id: grant.scope_id, priority: 2 },
    });
    const todo = await key("todo_task_save", {
      p_task: { topic: marker(), owner_family_id: parent.family_id, priority: 2 },
    });
    const template = await key("template_save", {
      p_template: {
        name: marker(),
        sections: [
          { title: "QA lista", kind: "parents", tasks: [{ title: "QA tétel", helpers_needed: 1 }] },
        ],
      },
    });
    const groupTemplate = await key("template_save", {
      p_template: {
        name: marker(),
        working_group_id: grant.scope_id,
        sections: [
          { title: "QA lista", kind: "parents", tasks: [{ title: "QA tétel", helpers_needed: 1 }] },
        ],
      },
    });
    const book = await key("library_book_add", {
      p_title: marker(),
      p_authors: "Fiktív Szerző",
      p_description: "QA",
      p_owner_parent_id: parent.id,
    });
    const otherBook = await key("library_book_add", {
      p_title: marker(),
      p_authors: "Fiktív Szerző",
      p_description: "QA",
      p_owner_parent_id: coord.id,
    });
    const recurrent = await key("recurring_schedule_save", {
      p_schedule_id: null,
      p_expected_version: null,
      p_title: marker(),
      p_category: "QA",
      p_owner_kind: "group",
      p_working_group_id: grant.scope_id,
      p_family_id: null,
      p_rota_job: null,
      p_interval_count: 2,
      p_start_date: nearDate(1).slice(0, 10),
      p_season_from: null,
      p_season_to: null,
    });
    await removeFamily(admin, archived.family);
    const removed = separateParentFamily.parents[0]!;
    const recordVersion = await version(db, "parents", removed.id);
    await key("parent_remove", { p_parent_id: removed.id, p_expected_version: recordVersion });
    return {
      family,
      archived,
      separateParentFamily,
      task,
      published,
      ev,
      community,
      groupTodo,
      todo,
      template,
      groupTemplate,
      book,
      otherBook,
      recurrent,
      approval: undefined as Awaited<ReturnType<typeof rpc>> | undefined,
      grant,
    };
  } finally {
    await db.end();
  }
}

function roleRoute(route: string) {
  if (
    route.startsWith("/szulo/ismetlodo/") ||
    route === "/szulo/esemenyek/uj" ||
    (/^\/szulo\/esemenyek\//.test(route) && /\/(feladatlista|szerkesztes|teendok)$/.test(route)) ||
    (/^\/szulo\/munkacsoportok\//.test(route) && /\/(kezeles|sablonok|ismetlodo)/.test(route))
  )
    return "coordinator";
  return undefined;
}

function example(route: string, f: Fixture) {
  let id: string | undefined;
  if (route.includes("/nyilvantartasok/"))
    id = route.endsWith("/szulo/[parentId]/eltavolitas/eredmeny")
      ? f.separateParentFamily.family
      : route.endsWith("/eredmeny")
        ? f.archived.family
        : f.family.family;
  if (route.includes("/archivum/")) id = f.archived.family;
  if (route.includes("/beosztas/")) id = f.published.id;
  if (route.includes("/schedule/") || route.includes("/feladatok/")) id = f.task.id;
  if (route.includes("/jovahagyasok/")) id = f.approval?.reference;
  if (route.includes("/esemenyek/"))
    id =
      route.startsWith("/teacher/") || (route.startsWith("/szulo/") && !roleRoute(route))
        ? f.community.reference
        : f.ev.reference;
  if (route.includes("/konyvtar/"))
    id = route.startsWith("/admin/") ? f.otherBook.reference : f.book.reference;
  if (route.includes("/munkacsoportok/")) id = f.grant.scope_id;
  if (route.includes("/ismetlodo/") && !route.includes("/munkacsoportok/"))
    id = f.recurrent.reference;
  if (route.includes("/sablonok/") && !route.includes("/munkacsoportok/"))
    id = f.template.reference;
  if (route.includes("/teendok/") && !route.includes("/esemenyek/")) id = f.todo.reference;
  const navigable = route.endsWith("/ismetlodo/uj")
    ? `${route}?csoport=${f.grant.scope_id}`
    : route;
  return navigable
    .replaceAll("[id]", id ?? "[id]")
    .replaceAll(
      "[parentId]",
      route.endsWith("/eredmeny") ? f.separateParentFamily.parents[0]!.id : f.family.parents[0]!.id,
    )
    .replaceAll("[taskId]", f.groupTodo.reference!)
    .replaceAll("[templateId]", f.groupTemplate.reference!)
    .replaceAll("[token]", "invalid-qa-route-sample");
}

function defaultRole(route: string) {
  const root = route.split("/")[1];
  return (
    entries.find((entry) => (entry[1] as readonly string[]).includes(root ?? ""))?.[0] ?? "public"
  );
}

base.describe("COMP-ROUTE complete frozen route inventory", () => {
  let f: Fixture;
  base.beforeAll(async ({ browser }) => {
    const admin = await session(browser, actor("super-admin"));
    const parent = await session(browser, actor("parent-1"));
    try {
      // The pending-request route needs a real request made by the family's session.
      f = await fixtures(admin.page);
      const db = await pilotDb();
      try {
        const place = await one(db, "select id,version from assignments where task_id=$1", [
          f.task.id,
        ]);
        f.approval = accepted(
          await rpc(
            parent.page,
            "cancellation_request",
            command({
              p_assignment_id: place.id,
              p_expected_version: place.version,
              p_reason: "QA",
            }),
          ),
        );
      } finally {
        await db.end();
      }
    } finally {
      await Promise.all([admin.context.close(), parent.context.close()]);
    }
  });
  const primary = allRoutes.filter((path) => !path.startsWith("/munkatars/"));
  for (const [label, , role] of entries) {
    const subset = primary.filter((route) => defaultRole(route) === label);
    for (let i = 0; i < subset.length; i += 11) {
      const paths = subset.slice(i, i + 11);
      base(`COMP-ROUTE ${label} pages ${i + 1}–${i + paths.length}`, async ({ browser }, info) => {
        const open = (name?: string) =>
          session(
            browser,
            name ? actor(name) : undefined,
            info.project.name === "qa-mobile-chrome" ? devices["Pixel 7"] : undefined,
          );
        const distinct = await open(role);
        const coord = paths.some(roleRoute) ? await open("group-admin-1") : undefined;
        const results: Array<{ route: string; HTTP?: number; screen: string }> = [];
        try {
          for (const route of paths)
            await base.step(route, async () => {
              const page = roleRoute(route) ? coord!.page : distinct.page;
              const path = example(route, f);
              expect(path).not.toContain("[");
              const response = await page.goto(path, { waitUntil: "domcontentloaded" });
              const row = { route, HTTP: response?.status(), screen: "server-error" };
              results.push(row);
              expect.soft(row.HTTP, route).toBe(200);
              if (route === "/api/readiness") {
                const body = await response?.json();
                expect.soft(body).toMatchObject({ status: "ready" });
                row.screen = "readiness-handler";
                return;
              }
              const heading = await page.getByRole("heading", { level: 1 }).allTextContents();
              const denied =
                heading.some((t) => access.test(t.trim())) ||
                (await page.locator('[data-testid$="-denied"]').first().isVisible());
              row.screen = denied
                ? "denied"
                : heading.some((t) => noModel.test(t.trim()))
                  ? "unavailable"
                  : heading.length
                    ? "heading"
                    : "no-heading";
              if (label !== "public") {
                expect.soft(denied, route).toBe(false);
                expect.soft(row.screen, route).toBe("heading");
              } else expect.soft(heading.length, route).toBeGreaterThan(0);
            });
        } finally {
          await info.attach("route-observations", {
            body: JSON.stringify(results),
            contentType: "application/json",
          });
          await Promise.all([distinct.context.close(), coord?.context.close()]);
        }
      });
    }
  }

  base(
    "COMP-ROUTE both legacy staff routes preserve allowed filters and destination access",
    async ({ browser }, info) => {
      const teacher = await session(
        browser,
        actor("teacher-1"),
        info.project.name === "qa-mobile-chrome" ? devices["Pixel 7"] : undefined,
      );
      const parent = await session(
        browser,
        actor("parent-1"),
        info.project.name === "qa-mobile-chrome" ? devices["Pixel 7"] : undefined,
      );
      const results: Array<{ route: string; HTTP?: number; screen: string }> = [];
      try {
        for (const route of allRoutes.filter((path) => path.startsWith("/munkatars/"))) {
          const old = example(route, f);
          const dest = old.replace("/munkatars/beosztas", "/teacher/schedule");
          const response = await teacher.page.request.get(old, { maxRedirects: 0 });
          expect(response.status()).toBe(307);
          expect(new URL(response.headers().location!, "http://127.0.0.1:3200").pathname).toBe(
            dest,
          );
          await teacher.page.goto(old);
          expect(new URL(teacher.page.url()).pathname).toBe(dest);
          await expect(teacher.page.getByRole("heading", { level: 1 }).first()).toBeVisible();
          await parent.page.goto(old);
          await expect(parent.page.getByText(access).first()).toBeVisible();
          results.push({ route, HTTP: 307, screen: "legacy-destination" });
        }
      } finally {
        await info.attach("route-observations", {
          body: JSON.stringify(results),
          contentType: "application/json",
        });
        await Promise.all([teacher.context.close(), parent.context.close()]);
      }
    },
  );

  for (const [role, routes] of [
    [
      "parent-1",
      ["/admin/beallitasok", "/admin/adatvedelem", "/admin/emlekeztetok", "/teacher/szulok"],
    ],
    ["teacher-1", ["/admin/nyilvantartasok", "/admin/tanev", "/szulo/fiokom", "/szulo/feladataim"]],
    [
      "group-admin-1",
      ["/admin/beallitasok", "/admin/tanev", "/admin/beosztas", "/admin/adatvedelem"],
    ],
  ] as const) {
    base(`COMP-ROUTE sensitive wrong-role boundaries for ${role}`, async ({ browser }, info) => {
      const user = await session(
        browser,
        actor(role),
        info.project.name === "qa-mobile-chrome" ? devices["Pixel 7"] : undefined,
      );
      try {
        for (const target of routes) {
          await user.page.goto(target);
          await expect.soft(user.page.getByText(access).first(), target).toBeVisible();
        }
      } finally {
        await user.context.close();
      }
    });
  }

  base(
    "COMP-ROUTE three principal areas and retired upload for a signed-out visitor",
    async ({ page }) => {
      for (const entry of ["/admin/nyilvantartasok", "/teacher/szulok", "/szulo/feladatok"]) {
        await page.goto(entry);
        await expect(page.getByRole("link", { name: /Bejelentkezés/i }).first()).toBeVisible();
      }
      expect((await page.goto("/admin/import"))?.status()).toBe(404);
    },
  );

  // Check server responses for the protected entry points using the same real sessions as the browser walk.
  const protectedRoutes = allRoutes.filter((route) =>
    /^\/(admin|szulo|teacher|munkatars)(\/|$)/.test(route),
  );
  for (const [label, role, groupsDenied] of [
    ["signed-out", undefined, ["admin", "szulo", "teacher", "munkatars"]],
    ["parent", "parent-1", ["admin", "teacher", "munkatars"]],
    ["teacher", "teacher-1", ["admin", "szulo"]],
    ["super-admin without parent membership", "super-admin", ["szulo", "teacher", "munkatars"]],
    ["coordinator", "group-admin-1", ["teacher", "munkatars"]],
  ] as const) {
    const restricted = protectedRoutes.filter((route) =>
      (groupsDenied as readonly string[]).includes(route.split("/")[1]!),
    );
    for (let i = 0; i < restricted.length; i += 24) {
      const paths = restricted.slice(i, i + 24);
      base(
        `COMP-ACCESS ${label} denied response matrix ${i + 1}–${i + paths.length}`,
        async ({ browser }, info) => {
          const visitor = await session(browser, role ? actor(role) : undefined);
          const results: Array<{
            route: string;
            role: string;
            http: number;
            servedProtectedShell: boolean;
            accessState: boolean;
          }> = [];
          try {
            for (const route of paths)
              await base.step(route, async () => {
                const page = visitor.page;
                const response = await page.request.get(example(route, f), { maxRedirects: 4 });
                const body = await response.text();
                const servedProtectedShell = body.includes('data-testid="app-shell-main"');
                const accessState =
                  /data-testid="(?:admin-denied|teacher-denied|parent-denied|parent-signed-out|parent-access-denied|parent-login-link|production-sign-in-link|sign-in-page)"/.test(
                    body,
                  );
                expect.soft(servedProtectedShell, route).toBe(false);
                expect.soft(accessState, route).toBe(true);
                results.push({
                  route,
                  role: label,
                  http: response.status(),
                  servedProtectedShell,
                  accessState,
                });
              });
          } finally {
            await info.attach("access-denied-matrix", {
              body: JSON.stringify(results),
              contentType: "application/json",
            });
            await visitor.context.close();
          }
        },
      );
    }
  }
});
