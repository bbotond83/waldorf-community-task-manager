import Link from "next/link";
import type { ReactNode } from "react";
import type { AdminItemModel } from "../../../src/application/index.ts";
import { statusDisplay } from "../../../src/application/status-labels.ts";
import { StatusBadge } from "../../../src/runtime/StatusBadge.tsx";
import { LIST_RETURN_PARAMETER } from "./AdminBackLink.tsx";

/**
 * Each item is one link (title and Hungarian state) that opens the item anywhere on the card.
 * With `returnQuery` (the list's search and status filter) the link carries it, so the detail
 * page's back link can return to the same filtered list. `marker` adds an extra mark after the state (the approvals list
 * marks urgent requests with it).
 */
export function ResponsiveCollection({
  items,
  basePath,
  testId,
  returnQuery = "",
  marker,
}: Readonly<{
  items: readonly AdminItemModel[];
  basePath: string;
  testId: string;
  returnQuery?: string;
  marker?: (item: AdminItemModel) => ReactNode;
}>) {
  return (
    <ul className="admin-collection" data-testid={testId}>
      {items.map((item) => (
        <li className="admin-card" key={item.id} data-testid={`${testId}-item-${item.id}`}>
          <Link
            className="admin-card-link"
            href={`${basePath}/${encodeURIComponent(item.id)}${
              returnQuery ? `?${LIST_RETURN_PARAMETER}=${encodeURIComponent(returnQuery)}` : ""
            }`}
            data-testid={`${testId}-open-${item.id}`}
          >
            <strong>{item.title}</strong>{" "}
            <StatusBadge className="admin-state-badge" {...statusDisplay(item.state)} />
            {marker?.(item)}
          </Link>
        </li>
      ))}
    </ul>
  );
}
