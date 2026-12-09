import Link from "next/link";
import { schedulePageHref } from "../../_lib/paging.ts";

/** Previous and next links with the page position; shown only when the list has more than one page. */
export function SchedulePager({
  page,
  pageCount,
  total,
  filterQuery,
}: Readonly<{ page: number; pageCount: number; total: number; filterQuery: string }>) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Lapozás" className="teacher-pagination" data-testid="teacher-schedule-pager">
      {page > 1 ? (
        <Link
          href={schedulePageHref(filterQuery, page - 1)}
          rel="prev"
          data-testid="teacher-schedule-pager-previous"
        >
          Előző oldal
        </Link>
      ) : (
        <span aria-disabled="true">Előző oldal</span>
      )}
      <span aria-current="page" data-testid="teacher-schedule-pager-position">
        {page}. oldal / {pageCount} ({total} bejegyzés)
      </span>
      {page < pageCount ? (
        <Link
          href={schedulePageHref(filterQuery, page + 1)}
          rel="next"
          data-testid="teacher-schedule-pager-next"
        >
          Következő oldal
        </Link>
      ) : (
        <span aria-disabled="true">Következő oldal</span>
      )}
    </nav>
  );
}
