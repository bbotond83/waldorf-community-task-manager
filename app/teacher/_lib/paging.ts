/** How many schedule entries one page of the teacher schedule shows. */
export const SCHEDULE_PAGE_SIZE = 50;

export type SchedulePage<T> = Readonly<{
  items: readonly T[];
  /** The page shown, counted from 1 and always inside the list. */
  page: number;
  pageCount: number;
  total: number;
}>;

/** The page number in the address: a whole number from 1, otherwise the first page. */
export function parseSchedulePage(value: string | string[] | undefined): number {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,6}$/.test(value)) return 1;
  return Number(value);
}

/** One page of a list; a page past the end shows the last page rather than nothing. */
export function paginateSchedule<T>(
  entries: readonly T[],
  requestedPage: number,
  pageSize: number = SCHEDULE_PAGE_SIZE,
): SchedulePage<T> {
  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  return {
    items: entries.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageCount,
    total: entries.length,
  };
}

/** The address of a page: the filter query, plus the page number from the second page on. */
export function schedulePageHref(filterQuery: string, page: number): string {
  const query = new URLSearchParams(filterQuery);
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return text ? `/teacher/schedule?${text}` : "/teacher/schedule";
}
