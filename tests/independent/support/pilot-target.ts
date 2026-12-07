import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import pg from "pg";
import { assertRunningStack, CONFIG, qaEnvironment, RUNTIME } from "../../../scripts/qa/cli.ts";

export const origin = "http://127.0.0.1:3200";

export async function pilotDb(connectionString?: string, readOnly = false): Promise<pg.Client> {
  const values = qaEnvironment();
  assertRunningStack();
  if (connectionString !== undefined && connectionString !== values.DATABASE_URL) {
    throw new Error("Independent QA database mismatch");
  }
  const client = new pg.Client({
    connectionString: values.DATABASE_URL,
    options:
      "-c search_path=worker_1,pg_catalog -c statement_timeout=7500 -c lock_timeout=6500" +
      (readOnly ? " -c default_transaction_read_only=on" : ""),
    application_name: "waldorf-independent-pilots",
  });
  await client.connect();
  try {
    const { rows } = await client.query(
      "select current_database() as db, current_schema() as schema, " +
        "to_regclass('worker_1.tasks') is not null as app_schema, current_setting('search_path') as path",
    );
    if (
      rows[0]?.db !== "postgres" ||
      rows[0]?.schema !== CONFIG.schema ||
      !rows[0]?.app_schema ||
      rows[0]?.path !== "worker_1,pg_catalog"
    ) {
      throw new Error("Independent QA database identity was not established");
    }
    return client;
  } catch (error) {
    await client.end();
    throw error;
  }
}

export interface PilotActor {
  email: string;
  password: string;
}

export function actor(label: string): PilotActor {
  const actors = JSON.parse(readFileSync(join(RUNTIME, "actors.json"), "utf8")) as Record<
    string,
    PilotActor
  >;
  const selected = actors[label];
  if (!selected?.email.endsWith("@example.test"))
    throw new Error("Fictitious QA actor unavailable");
  return selected;
}

export async function signIn(page: Page, person: PilotActor): Promise<void> {
  await page.goto("/bejelentkezes");
  await page.getByTestId("sign-in-email").fill(person.email);
  await page.getByTestId("sign-in-password").fill(person.password);
  await Promise.all([
    page.waitForResponse((response) => response.request().method() === "POST"),
    page.getByTestId("sign-in-submit").click(),
  ]);
}

export async function session(
  browser: Browser,
  person?: PilotActor,
  options?: BrowserContextOptions,
) {
  const context = await browser.newContext({ ...options, baseURL: origin });
  const page = await context.newPage();
  if (person) {
    await signIn(page, person);
    await expect
      .poll(async () => new URL(page.url()).pathname === "/bejelentkezes", {
        message: "Fictitious QA actor signed in",
      })
      .toBe(false);
  }
  return { context, page };
}

export async function submit(page: Page, button: string) {
  await Promise.all([
    page.waitForResponse((response) => response.request().method() === "POST"),
    page.getByTestId(button).click(),
  ]);
}

export async function messages(address: string) {
  if (!address.endsWith("@example.test")) throw new Error("Only fictitious mailboxes are allowed");
  const api = "http://127.0.0.1:55324/api/v1";
  const list = await fetch(`${api}/search?query=${encodeURIComponent(`to:${address}`)}`);
  if (!list.ok) throw new Error("Independent QA mail catcher unavailable");
  const { messages: found } = (await list.json()) as { messages: { ID: string }[] | null };
  return await Promise.all(
    (found ?? []).map(async ({ ID }) => {
      const resolved = await fetch(`${api}/message/${encodeURIComponent(ID)}`);
      if (!resolved.ok) throw new Error("Independent QA mail lookup failed");
      return (await resolved.json()) as {
        Subject: string;
        Text: string;
        To: { Address: string }[];
      };
    }),
  );
}
