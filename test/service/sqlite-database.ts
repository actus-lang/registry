import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { D1Database, D1PreparedStatement } from "../../src/service/env.js";

type SqlValue = string | number | null;

class SqliteStatement implements D1PreparedStatement {
  constructor(
    private readonly database: DatabaseSync,
    private readonly sql: string,
    private readonly values: SqlValue[] = [],
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new SqliteStatement(this.database, this.sql, values as SqlValue[]);
  }

  first<Row>(): Promise<Row | null> {
    const row = this.database.prepare(this.sql).get(...this.values);
    return Promise.resolve(row === undefined ? null : (row as Row));
  }

  run(): Promise<unknown> {
    return Promise.resolve(this.database.prepare(this.sql).run(...this.values));
  }
}

/** A real SQL database (node:sqlite) with `src/service/schema.sql` applied, in the shape of D1. */
export function sqliteDatabase(): D1Database {
  const database = new DatabaseSync(":memory:");
  database.exec(readFileSync(new URL("../../src/service/schema.sql", import.meta.url), "utf8"));
  return { prepare: (sql) => new SqliteStatement(database, sql) };
}
