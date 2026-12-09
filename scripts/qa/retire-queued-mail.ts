/** The schemas the QA stack migrates; each holds its own copy of the mail queue. */
export const QA_SCHEMAS = ["public", "worker_1", "worker_2", "worker_3", "worker_4"] as const;

/** The small part of a Postgres client this needs; `pg.Client` satisfies it. */
export interface QueryClient {
  query(sql: string): Promise<{ rowCount: number | null }>;
}

/**
 * Cancels every email still waiting to be sent (queued or retry_wait) in the QA schemas.
 *
 * A long-lived QA stack keeps old test emails, and a delivery pass sends oldest first, so
 * they delay a new test's own emails. Sent, failed and already cancelled rows are kept as
 * the record. The schema names come from the fixed list above, never from input.
 */
export async function retireQueuedMail(client: QueryClient): Promise<Record<string, number>> {
  const retired: Record<string, number> = {};
  for (const schema of QA_SCHEMAS) {
    const result = await client.query(
      `update ${schema}.email_deliveries set status = 'cancelled', finished_at = now() ` +
        `where status in ('queued', 'retry_wait')`,
    );
    retired[schema] = result.rowCount ?? 0;
  }
  return retired;
}
