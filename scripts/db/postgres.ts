import pg from "pg";
import { redactSecrets } from "../../src/runtime/database/redact.ts";
import { type SqlClient, ToolingError } from "./common.ts";
import type { DatabaseTls } from "./hosted-settings.ts";

type ClientFactory = (config: {
  connectionString: string;
  connectionTimeoutMillis: number;
  ssl?: DatabaseTls;
}) => {
  connect(): Promise<unknown>;
} & SqlClient;

const createPgClient: ClientFactory = (config) =>
  new pg.Client(config) as unknown as ReturnType<ClientFactory>;

/** Opens one Postgres connection for the tooling; the message of a failure never carries secrets. */
export async function connectPostgres(
  url: string,
  createClient: ClientFactory = createPgClient,
  tls?: DatabaseTls,
): Promise<SqlClient> {
  const client = createClient({
    connectionString: url,
    connectionTimeoutMillis: 5000,
    ...(tls ? { ssl: tls } : {}),
  });
  try {
    await client.connect();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ToolingError("connect", redactSecrets(message, [url]), {});
  }
  return client;
}
