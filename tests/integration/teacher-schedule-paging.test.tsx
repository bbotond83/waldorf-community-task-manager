import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TrackingEntry } from "../../src/application/index.ts";
import { ScheduleCollection } from "../../app/teacher/schedule/_components/ScheduleCollection.tsx";
import { SchedulePager } from "../../app/teacher/schedule/_components/SchedulePager.tsx";
import { parseTeacherFilters } from "../../app/teacher/_lib/filters.ts";
import {
  paginateSchedule,
  parseSchedulePage,
  SCHEDULE_PAGE_SIZE,
  schedulePageHref,
} from "../../app/teacher/_lib/paging.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const filters = parseTeacherFilters({}, []);
/** More entries than the 2,842 the retest measured on the unfiltered schedule (IQA COMP-A11Y). */
const VOLUME = 3000;
const entries: TrackingEntry[] = Array.from({ length: VOLUME }, (_, index) => ({
  id: `entry-${index}`,
  groupId: null,
  ownerDisplayName: null,
  assigneeDisplayNames: [],
  currentStatusLabel: "Nyitott",
  startsAt: "2026-08-13T06:30:00.000Z",
  endsAt: "2026-08-13T07:30:00.000Z",
  title: `Kitalált feladat ${index}`,
  location: "Keleti udvar",
}));

describe("teacher schedule paging", () => {
  it("keeps a long list's page small: one page of rows and cards, not all of them", () => {
    const shown = paginateSchedule(entries, 1);
    const { container } = render(<ScheduleCollection entries={shown.items} filters={filters} />);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(SCHEDULE_PAGE_SIZE);
    expect(container.querySelectorAll(".teacher-card")).toHaveLength(SCHEDULE_PAGE_SIZE);
    // The unfiltered page measured about 120,000 elements; a page must stay a few thousand at most.
    expect(container.querySelectorAll("*").length).toBeLessThan(5000);
  });

  it("reaches every entry exactly once across the pages", () => {
    const first = paginateSchedule(entries, 1);
    expect(first.pageCount).toBe(Math.ceil(VOLUME / SCHEDULE_PAGE_SIZE));
    const seen = new Set<string>();
    for (let page = 1; page <= first.pageCount; page += 1)
      for (const entry of paginateSchedule(entries, page).items) seen.add(entry.id);
    expect(seen.size).toBe(VOLUME);
  });

  it("shows the last page for a page past the end, and one empty page for an empty list", () => {
    expect(paginateSchedule(entries, 9999).page).toBe(Math.ceil(VOLUME / SCHEDULE_PAGE_SIZE));
    expect(paginateSchedule([], 4)).toMatchObject({ items: [], page: 1, pageCount: 1, total: 0 });
  });

  it("reads the page from the address and falls back to the first page for anything else", () => {
    expect(parseSchedulePage("3")).toBe(3);
    for (const bad of [undefined, "", "0", "-1", "abc", "2.5", "99999999", ["2", "3"]])
      expect(parseSchedulePage(bad)).toBe(1);
  });

  it("builds page addresses that keep the filter and leave page 1 bare", () => {
    expect(schedulePageHref("", 1)).toBe("/teacher/schedule");
    expect(schedulePageHref("groupId=g1&from=2026-08-01", 1)).toBe(
      "/teacher/schedule?groupId=g1&from=2026-08-01",
    );
    expect(schedulePageHref("groupId=g1", 3)).toBe("/teacher/schedule?groupId=g1&page=3");
  });

  it("shows previous and next links in the middle, and no pager for a single page", () => {
    const { rerender } = render(
      <SchedulePager page={2} pageCount={5} total={230} filterQuery="groupId=g1" />,
    );
    expect(screen.getByTestId("teacher-schedule-pager-previous")).toHaveAttribute(
      "href",
      "/teacher/schedule?groupId=g1",
    );
    expect(screen.getByTestId("teacher-schedule-pager-next")).toHaveAttribute(
      "href",
      "/teacher/schedule?groupId=g1&page=3",
    );
    expect(screen.getByTestId("teacher-schedule-pager-position")).toHaveTextContent(
      "2. oldal / 5 (230 bejegyzés)",
    );
    rerender(<SchedulePager page={1} pageCount={5} total={230} filterQuery="" />);
    expect(screen.queryByTestId("teacher-schedule-pager-previous")).toBeNull();
    rerender(<SchedulePager page={5} pageCount={5} total={230} filterQuery="" />);
    expect(screen.queryByTestId("teacher-schedule-pager-next")).toBeNull();
    rerender(<SchedulePager page={1} pageCount={1} total={3} filterQuery="" />);
    expect(screen.queryByTestId("teacher-schedule-pager")).toBeNull();
  });
});
