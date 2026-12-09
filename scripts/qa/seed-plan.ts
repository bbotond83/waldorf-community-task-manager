/**
 * The one place that says which seed set the independent QA stack loads.
 *
 * The large set (30 families, a published rota plan with picks) holds what the independent
 * suite needs on a fresh stack; the small set (6 families, a draft plan) does not.
 */
export type QaSeedSize = "small" | "large";

export const QA_SEED_SIZE: QaSeedSize = "large";

/** The accounts the independent suite signs in as. */
export const QA_ACTOR_TAGS = [
  "parent-1",
  "parent-2",
  "group-admin-1",
  "teacher-1",
  "super-admin",
] as const;

/** The arguments of `scripts/db/seed.ts` for the QA schema and a seed size. */
export function seedArguments(schema: string, size: QaSeedSize = QA_SEED_SIZE): string[] {
  return [
    "--experimental-strip-types",
    "scripts/db/seed.ts",
    "--schema",
    schema,
    ...(size === "large" ? ["--large"] : []),
  ];
}

/** The part of the seed fixture this uses. */
export interface SeedFixture {
  seedAccount(schema: string, tag: string, size: QaSeedSize): unknown;
}

/** The actor list written to `actors.json`, built for the same size the seed loaded. */
export function actorsFor(
  fixture: SeedFixture,
  schema: string,
  size: QaSeedSize = QA_SEED_SIZE,
): Record<string, unknown> {
  return Object.fromEntries(
    QA_ACTOR_TAGS.map((tag) => [tag, fixture.seedAccount(schema, tag, size)]),
  );
}
