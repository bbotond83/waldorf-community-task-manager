import { ToolingError } from "./common.ts";

/**
 * The hosted database address for the release workflow (free hosting, FR2.3, D3). The local tooling refuses any
 * address that is not on this machine; this is its counterpart for the one hosted database: it refuses an address on
 * this machine, so the hosted commands can never touch the local stack by mistake, and it insists on TLS.
 *
 * The address is the Supabase session pooler's connection string from the `hosted-release` environment. The only
 * query setting accepted is `sslmode`, and only `require` or `verify-full`; `sslmode=require` is added when it is
 * missing. Any other setting (for example `host=` or `hostaddr=`) could redirect the connection and is refused.
 * Error messages name the setting, never the value.
 */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const ACCEPTED_SSL_MODES: ReadonlySet<string> = new Set(["require", "verify-full"]);

export function readHostedDatabaseUrl(
  environment: Readonly<Record<string, string | undefined>>,
): string {
  const raw = environment.DATABASE_URL?.trim() ?? "";
  if (!raw) {
    throw new ToolingError("settings", "Missing DATABASE_URL.", { setting: "DATABASE_URL" });
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ToolingError("settings", "DATABASE_URL is not a valid address.", {
      setting: "DATABASE_URL",
    });
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new ToolingError("settings", "DATABASE_URL must be a postgres:// address.", {
      setting: "DATABASE_URL",
    });
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host.includes(",")) {
    throw new ToolingError("settings", "DATABASE_URL must name exactly one host.", {
      setting: "DATABASE_URL",
    });
  }
  if (LOOPBACK_HOSTS.has(host) || /^127\./.test(host)) {
    throw new ToolingError(
      "settings",
      'DATABASE_URL points at this machine; the hosted commands only reach the hosted database. Use "npm run db:migrate" for the local stack.',
      { setting: "DATABASE_URL" },
    );
  }
  const names = [...parsed.searchParams.keys()];
  if (names.some((name) => name !== "sslmode") || names.length > 1) {
    throw new ToolingError(
      "settings",
      "DATABASE_URL may carry only the sslmode setting; other settings could redirect the connection.",
      { setting: "DATABASE_URL" },
    );
  }
  const sslmode = parsed.searchParams.get("sslmode");
  if (sslmode === null) {
    parsed.searchParams.set("sslmode", "require");
  } else if (!ACCEPTED_SSL_MODES.has(sslmode)) {
    throw new ToolingError(
      "settings",
      "DATABASE_URL must use sslmode=require or sslmode=verify-full; the hosted database is reached over TLS only.",
      { setting: "DATABASE_URL" },
    );
  }
  return parsed.toString();
}

/** Certificate verification against the database provider's own authority; verification is never turned off. */
export type DatabaseTls = { ca: string; rejectUnauthorized: true };

/**
 * The hosted database address and, when `DATABASE_CA_CERT` holds the provider's certificate authority (PEM, public,
 * downloaded from the Supabase dashboard), the TLS setting that trusts it. Supabase signs its pooler certificate
 * itself, so without this the verified connection fails. The `pg` driver lets `sslmode` in the address override the
 * `ssl` option, so `sslmode` is removed once the certificate is given; TLS and full verification stay on through the
 * option.
 */
export function readHostedDatabase(environment: Readonly<Record<string, string | undefined>>): {
  url: string;
  ssl?: DatabaseTls;
} {
  const url = readHostedDatabaseUrl(environment);
  const ca = environment.DATABASE_CA_CERT?.trim();
  if (!ca) return { url };
  if (!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(ca)) {
    throw new ToolingError("settings", "DATABASE_CA_CERT must be a certificate in PEM form.", {
      setting: "DATABASE_CA_CERT",
    });
  }
  const parsed = new URL(url);
  parsed.searchParams.delete("sslmode");
  return { url: parsed.toString(), ssl: { ca, rejectUnauthorized: true } };
}
