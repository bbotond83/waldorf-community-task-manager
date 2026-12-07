import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";
import { test } from "../support/full-target.ts";

const lists = [
  [
    "parent-1",
    [
      "/szulo/ertesitesek",
      "/szulo/feladatok",
      "/szulo/feladataim",
      "/szulo/beosztas",
      "/szulo/cserek",
      "/szulo/esemenyek",
      "/szulo/allatok",
      "/szulo/konyvtar",
      "/szulo/teendok",
      "/szulo/munkacsoportok",
      "/szulo/szulok",
    ],
  ],
  [
    "teacher-1",
    [
      "/teacher/schedule",
      "/teacher/beosztas",
      "/teacher/esemenyek",
      "/teacher/allatok",
      "/teacher/konyvtar",
      "/teacher/teendok",
      "/teacher/munkacsoportok",
      "/teacher/szulok",
    ],
  ],
  [
    "super-admin",
    [
      "/admin/feladatok",
      "/admin/jovahagyasok",
      "/admin/nyilvantartasok",
      "/admin/archivum",
      "/admin/adatvedelem",
      "/admin/emlekeztetok",
      "/admin/esemenyek",
      "/admin/teendok",
      "/admin/konyvtar",
      "/admin/sablonok",
      "/admin/munkacsoportok",
      "/admin/cserek",
      "/admin/tanev",
      "/admin/beosztas",
    ],
  ],
] as const;

for (const [role, routes] of lists) {
  test(`COMP-NFR list response and narrow layout for ${role}`, async ({ qa }, info) => {
    const page = await qa.as(role);
    await page.setViewportSize({ width: 390, height: 844 });
    const dataset = await qa.db.query(`select
      (select count(*)::int from families where status='active') as active_family_count,
      (select count(*)::int from school_years where ends_on-starts_on>=280) as full_year_count`);
    expect(dataset.rows[0]!.active_family_count).toBeGreaterThanOrEqual(20);
    expect(dataset.rows[0]!.full_year_count).toBeGreaterThan(0);
    const results: Array<{
      route: string;
      firstMs: number | undefined;
      warmMs: number[];
      medianMs: number;
      lang: string;
      overflow: number;
    }> = [];
    for (const route of routes) {
      await test.step(route, async () => {
        const samples: number[] = [];
        for (let n = 0; n < 4; n++) {
          const start = performance.now();
          const response = await page.goto(route, { waitUntil: "domcontentloaded" });
          expect(response?.ok()).toBe(true);
          await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
          samples.push(Math.round(performance.now() - start));
        }
        const data = await page.evaluate(() => ({
          lang: document.documentElement.lang,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }));
        const median = [...samples.slice(1)].sort((a, b) => a - b)[1]!;
        results.push({
          route,
          firstMs: samples[0],
          warmMs: samples.slice(1),
          medianMs: median,
          ...data,
        });
        expect.soft(median, `${route} representative warm list median`).toBeLessThan(2000);
        expect.soft(data.lang, route).toMatch(/^hu(-HU)?$/i);
        expect.soft(data.overflow, `${route} horizontal document overflow`).toBeLessThanOrEqual(1);
      });
    }
    await info.attach("list-metrics", {
      body: JSON.stringify({ dataset: dataset.rows[0], results }),
      contentType: "application/json",
    });
  });
}

const accessibility = [
  [
    "parent-1",
    [
      "/szulo/fiokom",
      "/szulo/feladatok",
      "/szulo/esemenyek",
      "/szulo/allatok",
      "/szulo/teendok",
      "/szulo/konyvtar",
      "/informacio",
    ],
  ],
  ["teacher-1", ["/teacher/schedule", "/teacher/szulok", "/teacher/konyvtar"]],
  [
    "super-admin",
    [
      "/admin/adatvedelem",
      "/admin/nyilvantartasok/uj",
      "/admin/esemenyek/uj",
      "/admin/feladatok/uj",
      "/admin/sablonok/uj",
      "/admin/beallitasok",
    ],
  ],
] as const;

for (const [role, routes] of accessibility) {
  for (const route of routes) {
    test(`COMP-A11Y serious and critical rules on ${route} for ${role}`, async ({ qa }, info) => {
      const page = await qa.as(role);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      const output = await new AxeBuilder({ page }).analyze();
      const problems = output.violations
        .filter((issue) => issue.impact === "serious" || issue.impact === "critical")
        .map((issue) => ({
          rule: issue.id,
          impact: issue.impact,
          count: issue.nodes.length,
        }));
      await info.attach("accessibility-results", {
        body: JSON.stringify([{ route, problems }]),
        contentType: "application/json",
      });
      expect(problems, route).toEqual([]);
    });
  }
}

test("COMP-A11Y-FILTER a populated single-week teacher schedule passes serious and critical rules", async ({
  qa,
}, info) => {
  const page = await qa.as("teacher-1");
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const scope = await qa.db.query(`select g.id
    from groups g join tasks t on t.group_id=g.id
    where t.starts_at>=current_date and t.starts_at<current_date+7
    group by g.id order by count(*) desc limit 1`);
  if (scope.rows.length !== 1) throw new Error("Missing populated fictitious schedule interval");
  const route = `/teacher/schedule?groupId=${scope.rows[0]!.id}&from=${day(0)}&to=${day(6)}`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(route);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  expect(await page.getByText(/^A szűrés érvénytelen/i).count()).toBe(0);
  const result = await new AxeBuilder({ page }).analyze();
  const problems = result.violations
    .filter((issue) => issue.impact === "serious" || issue.impact === "critical")
    .map((issue) => ({
      rule: issue.id,
      impact: issue.impact,
      count: issue.nodes.length,
    }));
  await info.attach("accessibility-results", {
    body: JSON.stringify([{ route: "/teacher/schedule (one group, one week)", problems }]),
    contentType: "application/json",
  });
  expect(problems).toEqual([]);
});
