/** The part of a Cloudflare D1 prepared statement the service uses. */
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<Row>(): Promise<Row | null>;
  run(): Promise<unknown>;
}

/** The part of a Cloudflare D1 database the service uses; the real `D1Database` has this shape. */
export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
}

/** The bindings of the Worker (ADR-0143 [P6]): the database, the App secrets and the variables. */
export interface Env {
  readonly DB: D1Database;
  /** The numeric id of the registry GitHub App. */
  readonly GITHUB_APP_ID: string;
  /** The private key of the App as PKCS#8 PEM (`BEGIN PRIVATE KEY`). */
  readonly GITHUB_APP_PRIVATE_KEY: string;
  /** The installation of the App on the index repository. */
  readonly GITHUB_APP_INSTALLATION_ID: string;
  /** The index repository, `actus-lang/registry-index`. */
  readonly INDEX_REPOSITORY: string;
  /** The public client id of the registry GitHub App (not a secret); `GET /v1/login` hands it to `actus login`. Missing or empty answers 503. */
  readonly GITHUB_CLIENT_ID?: string;
  /** The audience that GitHub Actions tokens must name, `registry.actus-lang.org`. */
  readonly OIDC_AUDIENCE: string;
}
