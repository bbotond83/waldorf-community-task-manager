import { randomUUID } from "node:crypto";
import { devices, expect, test as base, type Page } from "@playwright/test";
import type pg from "pg";
import { assertRunningStack, qaEnvironment } from "../../../scripts/qa/cli.ts";
import { actor, messages, pilotDb, session, type PilotActor } from "./pilot-target.ts";
import { one } from "./pilot-fixtures.ts";

export const test = base.extend<{
  qa: { db: pg.Client; as: (person?: string | PilotActor) => Promise<Page> };
}>({
  qa: async ({ browser }, provide, info) => {
    const db = await pilotDb();
    const contexts: Awaited<ReturnType<typeof session>>["context"][] = [];
    try {
      await provide({
        db,
        as: async (person) => {
          const opened = await session(
            browser,
            typeof person === "string" ? actor(person) : person,
            info.project.name === "qa-mobile-chrome" ? devices["Pixel 7"] : undefined,
          );
          contexts.push(opened.context);
          return opened.page;
        },
      });
    } finally {
      await Promise.all([db.end(), ...contexts.map((context) => context.close())]);
    }
  },
});

type Rpc = Record<string, unknown> & { state?: string; reference?: string; code?: string };
let stackChecked = false;
export async function rpc(page: Page, name: string, args: Record<string, unknown> = {}) {
  if (!stackChecked) {
    assertRunningStack();
    stackChecked = true;
  }
  const env = qaEnvironment();
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error("Unrecognised QA operation");
  const token = (await page.context().cookies("http://127.0.0.1:3200")).find(
    (cookie) => cookie.name === "wb_access",
  )?.value;
  if (!token) throw new Error("No dedicated QA actor session");
  const response = await fetch(`http://127.0.0.1:55321/rest/v1/rpc/${name}`, {
    redirect: "error",
    method: "POST",
    headers: {
      apikey: env.SUPABASE_ANON_KEY!,
      Authorization: `Bearer ${token}`,
      "Content-Profile": "worker_1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const result = (await response.json()) as Rpc;
  if (!response.ok)
    throw new Error(`${name} QA RPC HTTP ${response.status} (${result.code ?? "no code"})`);
  return result;
}

export function command(fields: Record<string, unknown>, key = randomUUID()) {
  return { p_idempotency_key: key, ...fields };
}

export function accepted(result: Rpc) {
  expect(
    result.state,
    `Expected a successful QA operation (${result.code ?? "no outcome code"})`,
  ).toBe("success");
  return result;
}

export async function version(db: pg.Client, table: string, id: string) {
  if (
    ![
      "tasks",
      "events",
      "families",
      "parents",
      "parent_profiles",
      "rota_plans",
      "rota_weeks",
      "todo_tasks",
      "library_books",
      "library_loans",
      "checklist_tasks",
      "change_requests",
      "group_memberships",
      "recurring_occurrences",
      "recurring_schedules",
      "school_years",
    ].includes(table)
  )
    throw new Error("Unrecognised fixture version kind");
  return Number((await one(db, `select version from ${table} where id=$1`, [id])).version);
}

export async function lookupMailbox(address: string, pattern: RegExp): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        for (const mail of await messages(address)) {
          link = mail.Text?.match(pattern)?.[0];
          if (link) return true;
        }
        return false;
      },
      { message: "fictitious mailbox contains the relevant action link" },
    )
    .toBe(true);
  return link!;
}

export function nearDate(day: number) {
  return new Date(Date.now() + day * 86400000).toISOString();
}
