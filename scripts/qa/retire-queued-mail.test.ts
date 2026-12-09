import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { QA_SCHEMAS, retireQueuedMail } from "./retire-queued-mail.ts";

describe("retireQueuedMail", () => {
  it("cancels only queued and retry_wait rows, in every QA schema", async () => {
    const statements: string[] = [];
    const retired = await retireQueuedMail({
      query: async (sql) => {
        statements.push(sql);
        return { rowCount: 3 };
      },
    });
    assert.equal(statements.length, QA_SCHEMAS.length);
    for (const [index, schema] of QA_SCHEMAS.entries()) {
      const sql = statements[index] ?? "";
      assert.match(sql, new RegExp(`update ${schema}\\.email_deliveries`));
      assert.match(sql, /set status = 'cancelled'/);
      assert.match(sql, /where status in \('queued', 'retry_wait'\)/);
      assert.doesNotMatch(sql, /'sent'|'failed'|delete/i);
    }
    assert.deepEqual(retired, {
      public: 3,
      worker_1: 3,
      worker_2: 3,
      worker_3: 3,
      worker_4: 3,
    });
  });

  it("reports zero when no row matched", async () => {
    const retired = await retireQueuedMail({ query: async () => ({ rowCount: null }) });
    assert.equal(retired.worker_1, 0);
  });
});
