import type { AdminItemModel, ApplicationResult } from "../../../src/application/index.ts";

/**
 * Whether a removal has happened, as far as the record read can tell (data safety U3, BR8.1). A read that failed or
 * answered something unexpected is "unknown": it never reads as "not removed", because that would tell the person the
 * removal did not happen when the page only could not check.
 */
export type RemovalState = "removed" | "not-removed" | "unknown";

/** A family is removed once its record is archived. */
export function familyRemovalState(
  record: ApplicationResult<AdminItemModel> | undefined,
): RemovalState {
  if (record?.state !== "success" || record.data.kind !== "family") return "unknown";
  return record.data.state === "archived" ? "removed" : "not-removed";
}

/** A parent is removed once the family record no longer lists them. */
export function parentRemovalState(
  record: ApplicationResult<AdminItemModel> | undefined,
  parentId: string,
): RemovalState {
  const parents = record?.state === "success" ? record.data.details?.parents : undefined;
  if (parents === undefined) return "unknown";
  return parents.some((parent) => parent.id === parentId) ? "not-removed" : "removed";
}

/**
 * The request key of a removal form (data safety U3, BR8.2): built from the record and the version the screen shows,
 * with nothing random in it. A page drawn again for the same record and version carries the same key, so a second send
 * after an unknown outcome is a repeat that replays the stored answer; a changed version is a new request.
 */
export function removalRequestKey(kind: "family" | "parent", id: string, version: number): string {
  return `remove:${kind}:${id}:v${version}`;
}

/**
 * The request key of a lifecycle run: the family, its version and the outcome the button names, so the same key never
 * carries two different expectations (BR5.4).
 */
export function lifecycleRequestKey(id: string, version: number, outcome: string): string {
  return `lifecycle-${id}-v${version}-${outcome}`;
}
