/** The QA stack has its own containers, volumes, network, ports and frozen application tree. */
export interface QaConfig {
  schemaVersion: number;
  sourceSha: string;
  projectId: string;
  network: string;
  schema: string;
  ports: { api: number; database: number; mail: number; smtp: number; app: number };
}

export function assertQaConfig(value: unknown): asserts value is QaConfig {
  const config = value as QaConfig;
  if (
    config?.schemaVersion !== 1 ||
    !/^[a-f0-9]{40}$/.test(config.sourceSha ?? "") ||
    config.projectId !== "waldorf-independent-qa" ||
    config.network !== "waldorf-independent-qa" ||
    config.schema !== "worker_1" ||
    config.ports?.api !== 55321 ||
    config.ports?.database !== 55322 ||
    config.ports?.mail !== 55324 ||
    config.ports?.smtp !== 55325 ||
    config.ports?.app !== 3200
  ) {
    throw new Error(
      "QA_CONFIG_REFUSED: use the dedicated QA identity and ports, and a full source SHA",
    );
  }
}

/** Fail before migration, seeding or an application launch if any target escaped the QA stack. */
export function assertQaEnvironment(config: QaConfig, values: Record<string, string>): void {
  assertQaConfig(config);
  const matches = (name: string, protocol: string, port: number, pathname?: string) => {
    try {
      const url = new URL(values[name]!);
      return (
        url.protocol === protocol &&
        url.hostname === "127.0.0.1" &&
        Number(url.port) === port &&
        !url.search &&
        !url.hash &&
        (pathname === undefined || url.pathname === pathname)
      );
    } catch {
      return false;
    }
  };
  if (
    !matches("SUPABASE_URL", "http:", config.ports.api, "/") ||
    !matches("DATABASE_URL", "postgresql:", config.ports.database, "/postgres") ||
    !matches("APP_PUBLIC_URL", "http:", config.ports.app, "/") ||
    values.DATABASE_SCHEMA !== config.schema ||
    values.APP_HOST !== "127.0.0.1" ||
    values.APP_PORT !== String(config.ports.app) ||
    values.SMTP_HOST !== "127.0.0.1" ||
    values.SMTP_PORT !== String(config.ports.smtp) ||
    !values.SUPABASE_ANON_KEY ||
    !values.SUPABASE_SERVICE_ROLE_KEY ||
    !values.APP_SESSION_SECRET ||
    !values.FAMILY_FINGERPRINT_KEY
  ) {
    throw new Error(
      "QA_TARGET_REFUSED: environment must point exclusively at the isolated QA stack",
    );
  }
}

export type PortBindings = Record<string, { HostIp: string; HostPort: string }[] | null>;

/** Docker's actual bindings, rather than an acknowledgement flag, establish loopback-only exposure. */
export function assertQaBindings(config: QaConfig, containers: PortBindings[]): void {
  assertQaConfig(config);
  const expected = new Set([
    config.ports.api,
    config.ports.database,
    config.ports.mail,
    config.ports.smtp,
  ]);
  const found = new Set<number>();
  for (const ports of containers) {
    for (const bindings of Object.values(ports)) {
      for (const binding of bindings ?? []) {
        const port = Number(binding.HostPort);
        if (!["127.0.0.1", "::1"].includes(binding.HostIp) || !expected.has(port)) {
          throw new Error(
            "QA_BINDING_REFUSED: a QA port is unexpected or reachable beyond loopback",
          );
        }
        found.add(port);
      }
    }
  }
  if ([...expected].some((port) => !found.has(port))) {
    throw new Error("QA_BINDING_MISSING: not every required QA service has a published local port");
  }
}

/** Deliberately discard inherited application/database settings, NODE_OPTIONS and Supabase project tokens. */
export function cleanProcessEnvironment(
  inherited: Partial<NodeJS.ProcessEnv>,
  settings: Record<string, string>,
): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = { NODE_ENV: "production" };
  for (const key of [
    "PATH",
    "HOME",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "CI",
    "TERM",
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
  ]) {
    if (inherited[key]) result[key] = inherited[key];
  }
  return { ...result, ...settings, NEXT_TELEMETRY_DISABLED: "1" };
}
