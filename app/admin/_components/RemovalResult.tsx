import Link from "next/link";
import type {
  ApplicationResult,
  CoordinatorGroupModel,
  FlaggedItemListModel,
  RemovalSubjectModel,
} from "../../../src/application/index.ts";
import { formatShortDay } from "../../../src/application/rota-format.ts";
import {
  ERASURE_TEXTS,
  REMOVAL_FLAGGED_KIND_LABELS,
  REMOVAL_TEXTS,
} from "../../../src/data/copy.ts";
import type { RemovalState } from "../_lib/removal-state.ts";
import { AsyncStatePanel } from "./AsyncStatePanel.tsx";

/** What the address of a result page may carry: flags and group ids, never a name (see `app/admin/_lib/removal.ts`). */
export type RemovalResultQuery = Readonly<Record<string, string | string[] | undefined>>;

const WORDS = {
  parent: { done: REMOVAL_TEXTS.parentRemoved, notRemoved: "Ez a szülő nincs eltávolítva." },
  family: { done: REMOVAL_TEXTS.familyRemoved, notRemoved: "Ez a család nincs eltávolítva." },
} as const;

/** The group ids the address names; the page reads which of them still have no coordinator. */
export const namedGroups = (query: RemovalResultQuery): readonly string[] =>
  query.csoport === undefined ? [] : [query.csoport].flat();

/** How many sign-in addresses the removal could not erase yet (data safety U2, BR5.7); anything else reads as none. */
export function pendingErasures(query: RemovalResultQuery): number {
  const value = query.torles;
  return typeof value === "string" && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 0;
}

/**
 * What a removal left to handle (U14, W7): shown right after the removal and again from the archived family. Each part
 * stands on its own read (data safety U3, BR8.1): the confirmation and warnings come from what the removal itself
 * answered, so a failed read of the flagged items or of the record never hides that the removal happened; a record read
 * that failed says so instead of claiming the removal did not happen. Items and groups already handled are no longer
 * listed.
 */
export function RemovalResult({
  kind,
  removed,
  flagged,
  groups,
  query,
}: Readonly<{
  kind: RemovalSubjectModel["kind"];
  removed: RemovalState;
  flagged: ApplicationResult<FlaggedItemListModel>;
  groups: readonly CoordinatorGroupModel[];
  query: RemovalResultQuery;
}>) {
  const justRemoved = query.allapot === "eltavolitva" && removed !== "not-removed";
  return (
    <div className="admin-detail-grid">
      {justRemoved && (
        <div
          className="admin-action-state admin-action-state-success"
          role="status"
          data-testid="admin-removal-success"
        >
          <strong>{WORDS[kind].done}</strong>
        </div>
      )}
      {justRemoved && query.kijelentkezes === "sikertelen" && (
        <p
          className="admin-action-state admin-action-state-conflict"
          role="alert"
          data-testid="admin-removal-sign-out-warning"
        >
          {REMOVAL_TEXTS.signOutWarning}
        </p>
      )}
      {justRemoved && pendingErasures(query) > 0 && (
        <p
          className="admin-action-state admin-action-state-conflict"
          role="alert"
          data-testid="admin-removal-erasure-warning"
        >
          {ERASURE_TEXTS.pendingNotice(pendingErasures(query))}
        </p>
      )}
      {removed === "not-removed" && (
        <p role="status" data-testid="admin-removal-not-removed">
          {WORDS[kind].notRemoved}
        </p>
      )}
      {removed === "unknown" && (
        <p role="status" data-testid="admin-removal-unknown">
          {REMOVAL_TEXTS.recordUnknown}
        </p>
      )}
      {removed !== "not-removed" && (
        <AsyncStatePanel
          result={flagged}
          testId="admin-removal-result-state"
          emptyMessage="Nincs intézendő tétel."
        >
          {(data) => (
            <section data-testid="admin-removal-flagged">
              <h2>{REMOVAL_TEXTS.flaggedItems}</h2>
              {data.items.length === 0 ? (
                <p>Nincs intézendő tétel.</p>
              ) : (
                <ul className="admin-removal-items">
                  {data.items.map((item) => (
                    <li key={`${item.kind}:${item.itemId}:${item.onDate ?? ""}`}>
                      <span className="eyebrow">{REMOVAL_FLAGGED_KIND_LABELS[item.kind]}</span>
                      <Link className="admin-removal-item-link" href={item.link}>
                        {item.label}
                      </Link>
                      {item.onDate && <span>{formatShortDay(item.onDate)}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </AsyncStatePanel>
      )}
      {groups.length > 0 && (
        <section className="admin-rota-warning" data-testid="admin-removal-groups">
          <h2>{REMOVAL_TEXTS.groupsLeftWithoutCoordinator}</h2>
          <ul className="admin-removal-items">
            {groups.map((group) => (
              <li key={group.groupId}>
                <span>{group.groupName}</span>
                <Link
                  className="admin-removal-item-link"
                  href={`/admin/munkacsoportok/${group.groupId}`}
                  aria-label={`Koordinátor kijelölése: ${group.groupName}`}
                >
                  Koordinátor kijelölése
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
